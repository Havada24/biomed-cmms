/**
 * Tests de integración por módulo (además del smoke global):
 *  - Inventario: listado legacy (array) y paginado, filtros, ordenación,
 *    alta/baja/reactivación y departamentos.
 *  - Repuestos: listado paginado con lowTotal, CRUD, consumo/reposición de
 *    stock y control de stock insuficiente.
 *  - Contratos: CRUD y cálculo de estado (vigente/vencido/indefinido).
 *  - Calibración: alta de instrumento, registro de calibración (evento +
 *    actualización de fechas) e historial.
 *  - Copias de seguridad: endpoint /api/admin/backup crea una copia verificada
 *    en el directorio de datos (integridad SQLite) y el journal de migraciones
 *    es idempotente.
 *
 * Usan una BD aislada (BIOMED_DATA_DIR por worker de vitest) y app.inject().
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";

import { buildApp } from "../src/app.ts";
import { db, sqlite } from "../src/db/client.ts";
import { users, pushSubscriptions } from "../src/db/schema.ts";
import { eq } from "drizzle-orm";
import { verifyBackup } from "../src/lib/backup.ts";
import { getAppliedVersions, runMigrations } from "../src/db/migrate.ts";

let app: FastifyInstance;
let token = "";
let equipos: number[] = [];
let partId = 0;

const ip = (n: number) => `10.98.0.${n}`;
const h = (extra?: string) => ({ authorization: `Bearer ${token}`, "X-Centro": "1", ...(extra ? { "content-type": extra } : {}) });

beforeAll(async () => {
  const hash = await bcrypt.hash("admin123", 4);
  db.insert(users)
    .values({ name: "Admin Mod", username: "mod", email: "mod@test.local", passwordHash: hash, role: "admin", active: true, superadmin: true, centerId: 1, createdAt: new Date().toISOString() })
    .run();
  app = await buildApp();
  const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(1), payload: { email: "mod@test.local", password: "admin123" } });
  token = login.json().token as string;
});

afterAll(async () => {
  if (app) await app.close();
  // Windows no libera el fichero SQLite hasta cerrar la conexión.
  try {
    sqlite.close();
  } catch {
    /* ya cerrada */
  }
  fs.rmSync(process.env.BIOMED_DATA_DIR!, { recursive: true, force: true });
});

describe("inventario · paginación y filtros", () => {
  it("crea 3 equipos de prueba vía API", async () => {
    const base = [
      { name: "Monitor multiparamétrico", brand: "GE", model: "B40", serial: "PAG-001", inventoryNo: "PI-1", category: "Monitorización", riskClass: "medio", status: "operativo", department: "UCI", location: "UCI-1", gmdn: null, umdns: null, provider: null, purchaseDate: null, warrantyUntil: null, notes: null },
      { name: "Electrocardiógrafo", brand: "Nihon", model: "ECG-1350", serial: "PAG-002", inventoryNo: "PI-2", category: "Electromedicina", riskClass: "alto", status: "averiado", department: "Cardiología", location: "Planta 1", gmdn: null, umdns: null, provider: null, purchaseDate: null, warrantyUntil: null, notes: null },
      { name: "Bomba de infusión", brand: "BBraun", model: "Perfusor", serial: "PAG-003", inventoryNo: "PI-3", category: "Infusión", riskClass: "bajo", status: "operativo", department: "UCI", location: "UCI-3", gmdn: null, umdns: null, provider: null, purchaseDate: null, warrantyUntil: null, notes: null },
    ];
    for (const b of base) {
      const res = await app.inject({ method: "POST", url: "/api/equipment", headers: h(), payload: b });
      expect(res.statusCode).toBe(201);
      equipos.push(res.json().id as number);
    }
    expect(equipos).toHaveLength(3);
  });

  it("sin ?page devuelve el array completo (compatibilidad con selects)", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment", headers: h() });
    expect(res.statusCode).toBe(200);
    const body = res.json() as unknown[];
    expect(Array.isArray(body)).toBe(true);
    expect(body.length).toBe(3);
  });

  it("paginación server-side: total, página y página 2 vacía al pedir > total", async () => {
    const r1 = await app.inject({ method: "GET", url: "/api/equipment?page=1&pageSize=2", headers: h() });
    expect(r1.statusCode).toBe(200);
    const p1 = r1.json();
    expect(p1.total).toBe(3);
    expect(p1.page).toBe(1);
    expect(p1.pageSize).toBe(2);
    expect(p1.items).toHaveLength(2);

    const r2 = await app.inject({ method: "GET", url: "/api/equipment?page=2&pageSize=2", headers: h() });
    const p2 = r2.json();
    expect(p2.items).toHaveLength(1);

    const r3 = await app.inject({ method: "GET", url: "/api/equipment?page=9&pageSize=2", headers: h() });
    expect(r3.json().items).toHaveLength(0);
  });

  it("filtros de búsqueda, departamento, riesgo y estado funcionan en el modo paginado", async () => {
    const byQ = await app.inject({ method: "GET", url: "/api/equipment?q=PAG-003&page=1&pageSize=10", headers: h() });
    expect(byQ.json().total).toBe(1);
    expect(byQ.json().items[0].serial).toBe("PAG-003");

    const byDept = await app.inject({ method: "GET", url: "/api/equipment?department=UCI&page=1&pageSize=10", headers: h() });
    expect(byDept.json().total).toBe(2);

    const byRisk = await app.inject({ method: "GET", url: "/api/equipment?riskClass=alto&page=1&pageSize=10", headers: h() });
    expect(byRisk.json().total).toBe(1);

    const byStatus = await app.inject({ method: "GET", url: "/api/equipment?status=averiado&page=1&pageSize=10", headers: h() });
    expect(byStatus.json().total).toBe(1);
  });

  it("ordenación por serie ascendente y descendente en la página", async () => {
    const asc = await app.inject({ method: "GET", url: "/api/equipment?sort=serial&dir=asc&page=1&pageSize=10", headers: h() });
    const serialsAsc = asc.json().items.map((e: { serial: string }) => e.serial);
    expect(serialsAsc).toEqual([...serialsAsc].sort());

    const descRes = await app.inject({ method: "GET", url: "/api/equipment?sort=serial&dir=desc&page=1&pageSize=10", headers: h() });
    const serialsDesc = descRes.json().items.map((e: { serial: string }) => e.serial);
    expect(serialsDesc).toEqual([...serialsDesc].sort().reverse());
  });

  it("sort inválido se ignora (whitelist) y no produce error", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment?sort=password;DROP&page=1&pageSize=10", headers: h() });
    expect(res.statusCode).toBe(200);
    expect(res.json().items.length).toBeGreaterThan(0);
  });

  it("la baja blanda oculta el equipo por defecto y `includeBaja` lo muestra", async () => {
    const del = await app.inject({ method: "DELETE", url: `/api/equipment/${equipos[2]}`, headers: h() });
    expect(del.statusCode).toBe(200);

    const sinBaja = await app.inject({ method: "GET", url: "/api/equipment?page=1&pageSize=50", headers: h() });
    expect(sinBaja.json().total).toBe(2);

    const conBaja = await app.inject({ method: "GET", url: "/api/equipment?includeBaja=true&page=1&pageSize=50", headers: h() });
    expect(conBaja.json().total).toBe(3);

    const react = await app.inject({ method: "POST", url: `/api/equipment/${equipos[2]}/reactivate`, headers: h() });
    expect(react.statusCode).toBe(200);
  });

  it("GET /api/equipment/departments lista los servicios sin duplicados", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment/departments", headers: h() });
    expect(res.statusCode).toBe(200);
    const depts = res.json() as string[];
    expect(new Set(depts).size).toBe(depts.length);
    expect(depts).toContain("UCI");
  });

  it("GET /api/equipment/:id devuelve 404 para un id inexistente", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment/99999", headers: h() });
    expect(res.statusCode).toBe(404);
  });
});

describe("repuestos · stock y paginación", () => {
  it("crea repuestos y lista paginada con lowTotal", async () => {
    const r1 = await app.inject({ method: "POST", url: "/api/parts", headers: h(), payload: { name: "Batería GE B40", partNumber: null, category: "Baterías", stock: 3, minStock: 2, unitCost: 1200, unit: "ud", location: "Taller A1", notes: null } });
    expect(r1.statusCode).toBe(201);
    const r2 = await app.inject({ method: "POST", url: "/api/parts", headers: h(), payload: { name: "Sensor SPO2", partNumber: null, category: "Sensores", stock: 1, minStock: 2, unitCost: 800, unit: "ud", location: "Taller A1", notes: null } });
    expect(r2.statusCode).toBe(201);
    partId = r1.json().id as number;

    const all = await app.inject({ method: "GET", url: "/api/parts?page=1&pageSize=10", headers: h() });
    const paged = all.json();
    expect(paged.total).toBe(2);
    expect(paged.lowTotal).toBe(1); // solo el sensor está bajo su mínimo

    const lowOnly = await app.inject({ method: "GET", url: "/api/parts?low=true&page=1&pageSize=10", headers: h() });
    expect(lowOnly.json().total).toBe(1);
    expect(lowOnly.json().items[0].name).toContain("SPO2");
  });

  it("ordenación por stock en modo paginado", async () => {
    const res = await app.inject({ method: "GET", url: "/api/parts?sort=stock&dir=asc&page=1&pageSize=10", headers: h() });
    const stocks = res.json().items.map((p: { stock: number }) => p.stock) as number[];
    expect(stocks).toEqual([...stocks].sort((a, b) => a - b));
  });

  it("consumo reduce el stock y registra el uso", async () => {
    const usage = await app.inject({ method: "POST", url: `/api/parts/${partId}/usage`, headers: h(), payload: { qty: 1, note: "OT #1" } });
    expect(usage.statusCode).toBe(201);
    expect(usage.json().remaining).toBe(2);

    const hist = await app.inject({ method: "GET", url: `/api/parts/${partId}/usages`, headers: h() });
    expect(hist.json()).toHaveLength(1);
    expect(hist.json()[0].qty).toBe(1);
  });

  it("consumo con stock insuficiente → 409", async () => {
    const over = await app.inject({ method: "POST", url: `/api/parts/${partId}/usage`, headers: h(), payload: { qty: 99 } });
    expect(over.statusCode).toBe(409);
  });

  it("reposición incrementa el stock", async () => {
    const restock = await app.inject({ method: "POST", url: `/api/parts/${partId}/restock`, headers: h(), payload: { qty: 5 } });
    expect(restock.statusCode).toBe(200);
    expect(restock.json().stock).toBe(7);
  });
});

describe("contratos y calibración", () => {
  it("CRUD de contratos con cálculo de estado", async () => {
    const futuro = new Date(Date.now() + 400 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const pasado = new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const c1 = await app.inject({ method: "POST", url: "/api/contracts", headers: h(), payload: { supplier: "GE Service", type: "mantenimiento", equipmentId: equipos[0], description: null, startDate: new Date().toISOString().slice(0, 10), endDate: futuro, annualCost: 50000, notes: null } });
    expect(c1.statusCode).toBe(201);
    const c2 = await app.inject({ method: "POST", url: "/api/contracts", headers: h(), payload: { supplier: "Proveedor X", type: "garantia", equipmentId: null, description: null, startDate: pasado, endDate: null, annualCost: null, notes: null } });
    expect(c2.statusCode).toBe(201);

    const list = await app.inject({ method: "GET", url: "/api/contracts", headers: h() });
    const states = list.json() as Array<{ supplier: string; state: string }>;
    expect(states.find((c) => c.supplier === "GE Service")?.state).toBe("vigente");
    expect(states.find((c) => c.supplier === "Proveedor X")?.state).toBe("indefinido");

    const edit = await app.inject({ method: "PUT", url: `/api/contracts/${c1.json().id}`, headers: h(), payload: { supplier: "GE Service DR", type: "mantenimiento", equipmentId: null, startDate: null, endDate: pasado, annualCost: 100, description: "renovado", notes: null } });
    expect(edit.statusCode).toBe(200);

    const del = await app.inject({ method: "DELETE", url: `/api/contracts/${c2.json().id}`, headers: h() });
    expect(del.statusCode).toBe(200);
  });

  it("alta de instrumento de calibración y registro de evento", async () => {
    const inst = await app.inject({
      method: "POST",
      url: "/api/calibration",
      headers: h(),
      payload: { name: "Analizador de seguridad eléctrica", brand: "Fluke", model: "ESA615", serial: "CAL-001", category: "Seguridad eléctrica", location: "Laboratorio", intervalDays: 365, accredited: false, certLab: null, notes: null },
    });
    expect(inst.statusCode).toBe(201);
    const instrument = inst.json();
    expect(instrument.nextDue).toBeTruthy();
    const instId = instrument.id as number;

    const reg = await app.inject({
      method: "POST",
      url: "/api/calibration/register",
      headers: h(),
      payload: { instrumentId: instId, calibratedAt: new Date().toISOString(), certificateNo: `CERT-${Date.now()}`, result: "ok", accredited: true, labName: "ENAC Lab", accreditationNo: "123/LE4567", uncertainty: null, traceability: null, notes: null, operator: "Técnico Mod" },
    });
    expect(reg.statusCode).toBe(201);
    expect(new Date(reg.json().instrument.nextDue).getTime()).toBeGreaterThan(Date.now());

    const events = await app.inject({ method: "GET", url: `/api/calibration/${instId}/events`, headers: h() });
    expect(events.json().events).toHaveLength(1);
    expect(events.json().events[0].accreditationNo).toBe("123/LE4567");

    const list = await app.inject({ method: "GET", url: "/api/calibration", headers: h() });
    expect((list.json() as Array<{ state: string }>)[0].state).toBe("al_dia");
  });
});

describe("copias de seguridad y migraciones", () => {
  it("POST /api/admin/backup crea una copia verificada en el directorio de datos", async () => {
    const res = await app.inject({ method: "POST", url: "/api/admin/backup", headers: h() });
    expect(res.statusCode).toBe(200);
    const { ok, file, size } = res.json() as { ok: boolean; file: string; size: number };
    expect(ok).toBe(true);
    expect(size).toBeGreaterThan(0);
    expect(file).toMatch(/^biomed-backup-.*\.db$/);

    const backupPath = path.join(process.env.BIOMED_DATA_DIR!, "backups", file);
    expect(fs.existsSync(backupPath)).toBe(true);
    const check = verifyBackup(backupPath);
    expect(check.ok).toBe(true);
    expect(check.objects).toBeGreaterThan(0);
  });

  it("el journal de migraciones es idempotente y registra la versión aplicada", async () => {
    const applied = getAppliedVersions();
    expect(applied.has("0001")).toBe(true);
    const before = getAppliedVersions().size;
    const run = runMigrations();
    expect(run).toHaveLength(0); // nada que aplicar
    expect(getAppliedVersions().size).toBe(before);
  });
});

describe("notificaciones push", () => {
  const endpoint = "https://example.com/push/dev-1";

  it("GET /api/push/public-key devuelve la clave pública o null sin VAPID", async () => {
    const res = await app.inject({ method: "GET", url: "/api/push/public-key" });
    expect(res.statusCode).toBe(200);
    const { key } = res.json() as { key: string | null };
    expect(key === null || key.length > 10).toBe(true);
  });

  it("POST /api/push/subscribe guarda la suscripción del usuario (y reemplaza por endpoint)", async () => {
    const payload = { endpoint, keys: { p256dh: "abc".repeat(30), auth: "xyz".repeat(10) } };
    const res = await app.inject({ method: "POST", url: "/api/push/subscribe", headers: h(), payload });
    expect(res.statusCode).toBe(201);
    const rows = db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].p256dh).toBe(payload.keys.p256dh);
  });

  it("rechaza suscripciones inválidas con 400", async () => {
    const res = await app.inject({ method: "POST", url: "/api/push/subscribe", headers: h(), payload: { endpoint: "no-url", keys: {} } });
    expect(res.statusCode).toBe(400);
  });

  it("DELETE /api/push/subscribe elimina la suscripción", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/push/subscribe", headers: h(), payload: { endpoint } });
    expect(res.statusCode).toBe(200);
    const rows = db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).all();
    expect(rows).toHaveLength(0);
  });
});