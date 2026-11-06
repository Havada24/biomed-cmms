/**
 * Aislamiento multi-centro (tanda 5):
 *  - El superadmin global ve todos los centros y actúa en cualquiera vía
 *    X-Centro; sin cabecera tiene vista global (y no puede escribir).
 *  - El admin de un centro solo ve/escribe los datos de su centro: listados,
 *    detalle, contratos (equipo ajeno → 400) y NC.
 *  - Gestión de centros, backup y auditoría quedan reservados al superadmin.
 *
 * Usan una BD aislada (BIOMED_DATA_DIR) y app.inject().
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";

import { buildApp } from "../src/app.ts";
import { db, sqlite } from "../src/db/client.ts";
import { centers, contracts, equipment, nonConformities, users } from "../src/db/schema.ts";
import { eq } from "drizzle-orm";
// Efecto: aplica las migraciones sobre la BD aislada (incluye el centro base id 1).
import "../src/db/migrate.ts";

let app: FastifyInstance;
let tokGlobal = ""; // superadmin sin X-Centro (vista global)
let tokC1 = "";     // superadmin con X-Centro: 1
let tokC2 = "";     // admin del centro 2
let c1Equip = 0;    // equipo sembrado en el centro 1
let c2Equip = 0;    // equipo sembrado en el centro 2

const ip = (n: number) => `10.96.0.${n}`;
const auth = (t: string, center?: number | null) => ({
  authorization: `Bearer ${t}`,
  ...(center == null ? {} : { "X-Centro": String(center) }),
});
const login = async (email: string, n: number, center?: number | null) => {
  const res = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(n), payload: { email, password: "admin123" } });
  return (res.json().token ?? "") as string;
};

beforeAll(async () => {
  const t = new Date().toISOString();
  // Centro 2 (el 1 lo crea la migración 0004)
  db.insert(centers)
    .values({ name: "Centro de Prueba", code: "test-multi", active: true, createdAt: t })
    .onConflictDoNothing()
    .run();
  const c2 = db.select().from(centers).where(eq(centers.code, "test-multi")).get();
  const c2Id = c2?.id ?? 2;

  const hash = await bcrypt.hash("admin123", 4);
  db.insert(users)
    .values([
      { name: "Global Admin", username: "multi-global", email: "multi-global@test.local", passwordHash: hash, role: "admin", active: true, superadmin: true, centerId: 1, createdAt: t },
      { name: "Admin Centro 2", username: "multi-c2", email: "multi-c2@test.local", passwordHash: hash, role: "admin", active: true, superadmin: false, centerId: c2Id, createdAt: t },
    ])
    .run();

  // Un equipo en cada centro
  const e1 = db.insert(equipment)
    .values({ name: "Equipo centro 1", brand: "A", model: "M1", serial: "MUL-C1-001", inventoryNo: "MUL-1", category: "Monitorización", riskClass: "medio", status: "operativo", department: "UCI", location: "UCI-1", centerId: 1, createdAt: t })
    .returning()
    .get();
  const e2 = db.insert(equipment)
    .values({ name: "Equipo centro 2", brand: "B", model: "M2", serial: "MUL-C2-001", inventoryNo: "MUL-2", category: "Monitorización", riskClass: "medio", status: "operativo", department: "UCI", location: "UCI-2", centerId: c2Id, createdAt: t })
    .returning()
    .get();
  c1Equip = e1.id;
  c2Equip = e2.id;

  app = await buildApp();
  tokGlobal = await login("multi-global@test.local", 1);
  tokC1 = await login("multi-global@test.local", 2, 1);
  tokC2 = await login("multi-c2@test.local", 3);
  // El centro elegido se conserva en el token del usuario; el superadmin solo lo
  // cambia con X-Centro en cada petición, así que tokC1 fuerza la cabecera.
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

describe("aislamiento de lectura", () => {
  it("el superadmin global ve los equipos de ambos centros", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment?page=1&pageSize=50", headers: auth(tokGlobal, null) });
    expect(res.statusCode).toBe(200);
    const total = res.json().total as number;
    expect(total).toBeGreaterThanOrEqual(2);
  });

  it("el admin del centro 2 solo ve su centro", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment?page=1&pageSize=50", headers: auth(tokC2) });
    expect(res.statusCode).toBe(200);
    const items = res.json().items as Array<{ id: number }>;
    expect(items.map((i) => i.id)).not.toContain(c1Equip);
    expect(items.map((i) => i.id)).toContain(c2Equip);
  });

  it("el superadmin con X-Centro 1 solo ve el centro 1", async () => {
    const res = await app.inject({ method: "GET", url: "/api/equipment?page=1&pageSize=50", headers: auth(tokC1, 1) });
    const items = res.json().items as Array<{ id: number }>;
    expect(items.map((i) => i.id)).toContain(c1Equip);
    expect(items.map((i) => i.id)).not.toContain(c2Equip);
  });

  it("un usuario del centro 2 no puede leer el detalle de un equipo del centro 1", async () => {
    const res = await app.inject({ method: "GET", url: `/api/equipment/${c1Equip}`, headers: auth(tokC2) });
    expect(res.statusCode).toBe(404);
  });
});

describe("aislamiento de escritura", () => {
  const payload = (name: string, brand: string, model: string, serial: string, department: string, location: string) => ({
    name,
    brand,
    model,
    serial,
    inventoryNo: serial,
    category: "Monitorización",
    riskClass: "medio" as const,
    status: "operativo" as const,
    department,
    location,
    gmdn: null,
    umdns: null,
    provider: null,
    purchaseDate: null,
    warrantyUntil: null,
    notes: null,
  });

  it("escribir sin centro (superadmin global) se rechaza con 400", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/equipment",
      headers: auth(tokGlobal, null),
      payload: payload("X", "X", "X", "X-1", "UCI", "UCI-9"),
    });
    expect(res.statusCode).toBe(400);
  });

  it("el admin del centro 2 crea un equipo en SU centro", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/equipment",
      headers: auth(tokC2),
      payload: payload("Nuevo del centro 2", "C", "M3", "MUL-C2-0022", "UCI", "UCI-3"),
    });
    expect(res.statusCode).toBe(201);
    const row = db.select().from(equipment).where(eq(equipment.serial, "MUL-C2-0022")).get();
    expect(row?.centerId).toBe(2);
  });

  it("el superadmin crea en el centro elegido con X-Centro", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/equipment",
      headers: auth(tokC1, 1),
      payload: payload("Nuevo del centro 1", "D", "M4", "MUL-C1-0022", "UCI", "UCI-4"),
    });
    expect(res.statusCode).toBe(201);
    const row = db.select().from(equipment).where(eq(equipment.serial, "MUL-C1-0022")).get();
    expect(row?.centerId).toBe(1);
  });

  it("un contrato del centro 2 no puede referenciar un equipo del centro 1", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/contracts",
      headers: auth(tokC2),
      payload: { supplier: "Proveedor", type: "mantenimiento", equipmentId: c1Equip, description: null, startDate: "2026-01-01", endDate: null, annualCost: 100, notes: null },
    });
    expect(res.statusCode).toBe(400);
    const ok = await app.inject({
      method: "POST",
      url: "/api/contracts",
      headers: auth(tokC2),
      payload: { supplier: "Proveedor 2", type: "mantenimiento", equipmentId: c2Equip, description: null, startDate: "2026-01-01", endDate: null, annualCost: 100, notes: null },
    });
    expect(ok.statusCode).toBe(201);
  });

  it("las NC del centro 2 quedan en el centro 2 con su propia serie de código", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/non-conformities",
      headers: auth(tokC2),
      payload: { title: "Fuga de corriente NC centro 2", description: "Detectada en verificación", severity: "media", source: "verificacion", equipmentId: c2Equip },
    });
    expect(res.statusCode).toBe(201);
    const row = db.select().from(nonConformities).where(eq(nonConformities.code, res.json().code)).get();
    expect(row?.centerId).toBe(2);
    expect(row?.equipmentId).toBe(c2Equip);
  });

  it("el superadmin global ve las NC de ambos centros", async () => {
    const res = await app.inject({ method: "GET", url: "/api/non-conformities", headers: auth(tokGlobal, null) });
    expect(res.statusCode).toBe(200);
    expect(res.json().total).toBeGreaterThanOrEqual(1);
  });
});

describe("operaciones globales restringidas", () => {
  it("solo el superadmin puede crear centros", async () => {
    const forbidden = await app.inject({ method: "POST", url: "/api/centers", headers: auth(tokC2), payload: { name: "No autorizado", code: "no-nope" } });
    expect(forbidden.statusCode).toBe(403);
    const ok = await app.inject({ method: "POST", url: "/api/centers", headers: auth(tokC1, null), payload: { name: "Nuevo Hospital", code: "nuevo-hosp" } });
    expect(ok.statusCode).toBe(201);
    const dup = await app.inject({ method: "POST", url: "/api/centers", headers: auth(tokC1, null), payload: { name: "Otro", code: "nuevo-hosp" } });
    expect(dup.statusCode).toBe(409);
  });

  it("el listado de centros del admin local solo muestra su centro", async () => {
    const res = await app.inject({ method: "GET", url: "/api/centers", headers: auth(tokC2) });
    const list = res.json() as Array<{ id: number }>;
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(2);
  });

  it("backup y auditoría requieren superadmin", async () => {
    const backupC2 = await app.inject({ method: "POST", url: "/api/admin/backup", headers: auth(tokC2) });
    expect(backupC2.statusCode).toBe(403);
    const backupGlobal = await app.inject({ method: "POST", url: "/api/admin/backup", headers: auth(tokC1, null) });
    expect(backupGlobal.statusCode).toBe(200);

    const auditC2 = await app.inject({ method: "GET", url: "/api/audit", headers: auth(tokC2) });
    expect(auditC2.statusCode).toBe(403);
    const auditGlobal = await app.inject({ method: "GET", url: "/api/audit", headers: auth(tokC1, null) });
    expect(auditGlobal.statusCode).toBe(200);
  });
});

describe("borrado de centros", () => {
  it("solo el superadmin puede borrar centros", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/centers/1", headers: auth(tokC2) });
    expect(res.statusCode).toBe(403);
  });

  it("devuelve 404 si el centro no existe", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/centers/99999", headers: auth(tokC1, null) });
    expect(res.statusCode).toBe(404);
  });

  it("no deja borrar el centro en el que se está trabajando", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/centers/1", headers: auth(tokC1, 1) });
    expect(res.statusCode).toBe(400);
    expect((res.json().error as string)).toMatch(/en el que estás trabajando/);
  });

  it("no borra un centro con datos: 409 con el desglose", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/centers/1", headers: auth(tokC1, null) });
    expect(res.statusCode).toBe(409);
    const body = res.json() as { error: string; usage: Array<{ table: string; rows: number }> };
    expect(body.usage.length).toBeGreaterThan(0);
    expect(body.error).toMatch(/usuarios|equipos|OTs/);

    // Sigue existiendo (el histórico no se destruye)
    const list = await app.inject({ method: "GET", url: "/api/centers", headers: auth(tokC1, null) });
    expect((list.json() as Array<{ id: number }>).some((c) => c.id === 1)).toBe(true);
  });

  it("borra un centro vacío y deja de existir", async () => {
    const create = await app.inject({
      method: "POST",
      url: "/api/centers",
      headers: auth(tokC1, null),
      payload: { name: "Centro para borrar", code: "borrar-me" },
    });
    expect(create.statusCode).toBe(201);
    const id = (create.json().id as number) ?? 0;

    const del = await app.inject({ method: "DELETE", url: `/api/centers/${id}`, headers: auth(tokC1, null) });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ ok: true });

    const again = await app.inject({ method: "DELETE", url: `/api/centers/${id}`, headers: auth(tokC1, null) });
    expect(again.statusCode).toBe(404);

    const list = await app.inject({ method: "GET", url: "/api/centers", headers: auth(tokC1, null) });
    expect((list.json() as Array<{ id: number }>).some((c) => c.id === id)).toBe(false);
  });
});