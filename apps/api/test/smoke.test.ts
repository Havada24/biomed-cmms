/**
 * Smoke tests de la API (regresión de flujos críticos):
 *  - health, login (éxito/fallo) y rate-limit de login
 *  - acceso protegido sin/con token
 *  - bucle IEC 62353: verificación no conforme → NC automática + equipo averiado
 *  - ISO 9001: cierre de NC con verificación de eficacia (rechazo "no eficaz")
 *  - contraseñas: cambio propio y reset por admin
 *
 * Usan una BD y un directorio de datos aislados (BIOMED_DATA_DIR) y la app
 * con app.inject() (sin abrir puerto), con IPs distintas para no compartir
 * el rate-limit por IP.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";

// Nota: BIOMED_DATA_DIR / JWT_SECRET / NODE_ENV se fijan en test/setup-env.ts,
// que vitest carga antes de importar este fichero (aislamiento real de la BD).

import { buildApp } from "../src/app.ts";
import { db } from "../src/db/client.ts";
import { equipment, nonConformities, users } from "../src/db/schema.ts";
import "../src/db/migrate.ts";

let app: FastifyInstance;
let adminId: number;
let equipId: number;
let token = "";

const ip = (n: number) => `10.99.0.${n}`;

beforeAll(async () => {
  const hash = await bcrypt.hash("admin123", 4);
  const admin = db.insert(users)
    .values({ name: "Tester Admin", email: "admin@test.local", passwordHash: hash, role: "admin", active: true, createdAt: new Date().toISOString() })
    .returning()
    .get();
  adminId = admin.id;
  const eq = db.insert(equipment)
    .values({
      name: "Monitor multiparamétrico",
      brand: "GE",
      model: "M-Test",
      serial: "SER-TEST-001",
      inventoryNo: "TT-001",
      category: "Monitorización",
      riskClass: "medio",
      status: "operativo",
      department: "UCI",
      location: "UCI-1",
      createdAt: new Date().toISOString(),
    })
    .returning()
    .get();
  equipId = eq.id;
  app = await buildApp();
  const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(1), payload: { email: "admin@test.local", password: "admin123" } });
  token = login.json().token as string;
});

afterAll(async () => {
  if (app) await app.close();
  fs.rmSync(process.env.BIOMED_DATA_DIR!, { recursive: true, force: true });
});

describe("salud y autenticación", () => {
  it("GET /api/health responde 200", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("ok");
  });

  it("login correcto devuelve token y usuario", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(2), payload: { email: "admin@test.local", password: "admin123" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeTruthy();
    expect(res.json().user.role).toBe("admin");
  });

  it("login con contraseña incorrecta → 401", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(3), payload: { email: "admin@test.local", password: "incorrecta1" } });
    expect(res.statusCode).toBe(401);
  });

  it("acusación de login: el intento 11 desde la misma IP → 429", async () => {
    for (let i = 0; i < 10; i++) {
      const r = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(50), payload: { email: "admin@test.local", password: "incorrecta1" } });
      expect(r.statusCode).not.toBe(429);
    }
    const r11 = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(50), payload: { email: "admin@test.local", password: "incorrecta1" } });
    expect(r11.statusCode).toBe(429);
  });

  it("rutas protegidas: sin token → 401, con token → 200", async () => {
    const anon = await app.inject({ method: "GET", url: "/api/equipment?pageSize=5" });
    expect(anon.statusCode).toBe(401);
    const auth = await app.inject({ method: "GET", url: "/api/equipment?pageSize=5", headers: { authorization: `Bearer ${token}` } });
    expect(auth.statusCode).toBe(200);
  });
});

describe("bucle IEC 62353 → ISO 9001", () => {
  it("verificación no conforme crea NC automática y deja el equipo averiado", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/tests",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        equipmentId: equipId,
        testedAt: new Date().toISOString(),
        testerBrand: "SeguridadLab",
        testerModel: "Fluent 3.0",
        standard: "IEC/EN 62353",
        method: "fuga_directa",
        value: 520,
        unit: "µA",
        limit: 500,
        passed: false,
        notes: "Smoke test",
        operator: "Tester",
      },
    });
    expect(res.statusCode).toBe(201);

    const nc = db.select().from(nonConformities).all();
    const found = nc.filter((n) => n.title.includes("62353"));
    expect(found.length).toBeGreaterThan(0);
    const first = found[0];
    expect(first.source).toBe("verificacion");
    expect(first.equipmentId).toBe(equipId);
    expect(first.state).toBe("abierta");

    const eqRow = db.select().from(equipment).all().find((e) => e.id === equipId);
    expect(eqRow?.status).toBe("averiado");
  });

  it("cierre de NC: 'no eficaz' se rechaza y 'eficaz' cierra con datos de eficacia", async () => {
    const nc = db.select().from(nonConformities).all().find((n) => n.title.includes("62353"))!;
    const noEficaz = await app.inject({
      method: "POST",
      url: `/api/non-conformities/${nc.id}/close`,
      headers: { authorization: `Bearer ${token}` },
      payload: { eficacia: "no_eficaz", nota: "reincide" },
    });
    expect(noEficaz.statusCode).toBe(400);
    const sigue = db.select().from(nonConformities).all().find((n) => n.id === nc.id)!;
    expect(sigue.state).toBe("abierta");

    const ok = await app.inject({
      method: "POST",
      url: `/api/non-conformities/${nc.id}/close`,
      headers: { authorization: `Bearer ${token}` },
      payload: { eficacia: "eficaz", nota: "reensayo OK" },
    });
    expect(ok.statusCode).toBe(200);
    const cerrada = db.select().from(nonConformities).all().find((n) => n.id === nc.id)!;
    expect(cerrada.state).toBe("cerrada");
    expect(cerrada.eficacia).toBe("eficaz");
    expect(cerrada.eficaciaNota).toBe("reensayo OK");
  });
});

describe("contraseñas", () => {
  it("cambio propio rechaza contraseña actual incorrecta", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: "mal", newPassword: "nueva123" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("cambio propio correcto + login con la nueva contraseña", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: "admin123", newPassword: "temporal123" },
    });
    expect(res.statusCode).toBe(200);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(4), payload: { email: "admin@test.local", password: "temporal123" } });
    expect(login.statusCode).toBe(200);
  });

  it("reset por admin restaura el acceso", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/users/${adminId}/reset-password`,
      headers: { authorization: `Bearer ${token}` },
      payload: { newPassword: "admin123" },
    });
    expect(res.statusCode).toBe(200);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(5), payload: { email: "admin@test.local", password: "admin123" } });
    expect(login.statusCode).toBe(200);
  });
});