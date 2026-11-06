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
import { db, sqlite } from "../src/db/client.ts";
import { equipment, nonConformities, users } from "../src/db/schema.ts";
import "../src/db/migrate.ts";

let app: FastifyInstance;
let adminId: number;
let equipId: number;
let token = "";

const ip = (n: number) => `10.99.0.${n}`;

/** Construye un body multipart/form-data para testear subidas con app.inject() */
function multipart(
  fields: Record<string, string>,
  file: { name: string; mime: string; data: Buffer }
): { body: Buffer; contentType: string } {
  const boundary = "----Biomed" + Math.random().toString(36).slice(2);
  const chunks: Buffer[] = [];
  const push = (s: string) => chunks.push(Buffer.from(s));
  for (const [k, v] of Object.entries(fields)) {
    push(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  }
  push(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.mime}\r\n\r\n`
  );
  chunks.push(file.data);
  push(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** PNG 1x1 válido (firma \x89PNG real) para los tests de subida */
const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

beforeAll(async () => {
  const hash = await bcrypt.hash("admin123", 4);
  const admin = db.insert(users)
    .values({ name: "Tester Admin", username: "admin", email: "admin@test.local", passwordHash: hash, role: "admin", active: true, centerId: 1, createdAt: new Date().toISOString() })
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
      centerId: 1,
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
  // Windows no libera el fichero SQLite hasta cerrar la conexión.
  try {
    sqlite.close();
  } catch {
    /* ya cerrada */
  }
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

  it("login por nombre de usuario devuelve token y el username", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(21), payload: { username: "admin", password: "admin123" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeTruthy();
    expect(res.json().user.username).toBe("admin");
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
    const oldToken = token;
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: "admin123", newPassword: "temporal123" },
    });
    expect(res.statusCode).toBe(200);
    // Tanda 8a: el cambio invalida los tokens emitidos previamente
    const meRevoked = await app.inject({ method: "GET", url: "/api/auth/me", headers: { authorization: `Bearer ${oldToken}` } });
    expect(meRevoked.statusCode).toBe(401);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(4), payload: { email: "admin@test.local", password: "temporal123" } });
    expect(login.statusCode).toBe(200);
    token = login.json().token as string; // renovar la sesión del resto de tests
  });

  it("reset por admin restaura el acceso (y revoca los tokens previos)", async () => {
    const preResetToken = token;
    const res = await app.inject({
      method: "POST",
      url: `/api/users/${adminId}/reset-password`,
      headers: { authorization: `Bearer ${token}` },
      payload: { newPassword: "admin123" },
    });
    expect(res.statusCode).toBe(200);
    const meRevoked = await app.inject({ method: "GET", url: "/api/auth/me", headers: { authorization: `Bearer ${preResetToken}` } });
    expect(meRevoked.statusCode).toBe(401);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(5), payload: { email: "admin@test.local", password: "admin123" } });
    expect(login.statusCode).toBe(200);
    token = login.json().token as string;
  });
});

describe("seguridad · tanda 8a (uploads y aviso público)", () => {
  it("rechaza subir .html con 415 (XSS almacenado bloqueado)", async () => {
    const { body, contentType } = multipart(
      { entityType: "equipment", entityId: String(equipId) },
      { name: "evil.html", mime: "text/html", data: Buffer.from("<script>alert(1)</script>") }
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { authorization: `Bearer ${token}`, "content-type": contentType },
      payload: body,
    });
    expect(res.statusCode).toBe(415);
  });

  it("rechaza archivo con tipo declarado falso (PNG que en realidad es HTML) → 415", async () => {
    const { body, contentType } = multipart(
      { entityType: "equipment", entityId: String(equipId) },
      { name: "fake.png", mime: "image/png", data: Buffer.from("<script>alert(1)</script>") }
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { authorization: `Bearer ${token}`, "content-type": contentType },
      payload: body,
    });
    expect(res.statusCode).toBe(415);
  });

  it("sube un PNG válido y lo sirve como descarga con content-type seguro", async () => {
    const { body, contentType } = multipart(
      { entityType: "equipment", entityId: String(equipId) },
      { name: "foto.png", mime: "image/png", data: VALID_PNG }
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { authorization: `Bearer ${token}`, "content-type": contentType },
      payload: body,
    });
    expect(res.statusCode).toBe(201);
    const { url } = res.json();
    expect(url).toMatch(/^\/uploads\/att-[0-9a-f-]+\.png$/);

    const file = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.headers["content-disposition"]).toContain("attachment");
    // traversal: pedir la ruta con ../ debe resolver al fichero seguro o fallar limpio
    const trav = await app.inject({ method: "GET", url: "/uploads/../../etc/passwd", headers: { authorization: `Bearer ${token}` } });
    expect([400, 403, 404]).toContain(trav.statusCode);
  });

  it("aviso público: equipo inexistente responde 201 uniforme sin id (sin oráculo de inventario)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/public/aviso",
      remoteAddress: ip(60),
      payload: { equipmentId: 99999, reportedBy: "P. Prueba", description: "Test auditoría no conforme" },
    });
    expect(res.statusCode).toBe(201);
    const json = res.json();
    expect(json.ok).toBe(true);
    expect(json.id).toBeUndefined();
  });

  it("aviso público: rate-limit propio → 429 al intento 11 de la misma IP", async () => {
    const payload = { equipmentId: 99999, reportedBy: "P. Prueba", description: "Test auditoría no conforme" };
    for (let i = 0; i < 10; i++) {
      const r = await app.inject({ method: "POST", url: "/api/public/aviso", remoteAddress: ip(61), payload });
      expect(r.statusCode).not.toBe(429);
    }
    const r11 = await app.inject({ method: "POST", url: "/api/public/aviso", remoteAddress: ip(61), payload });
    expect(r11.statusCode).toBe(429);
  });
});

describe("seguridad · tanda 8b (autorización y validación)", () => {
  let wo1Id = 0;
  let wo2CheckId = 0;

  it("PATCH /api/users con body vacío → 400", async () => {
    const res = await app.inject({ method: "PATCH", url: `/api/users/${adminId}`, headers: { authorization: `Bearer ${token}` }, payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it("admin no puede cambiar su propio rol", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: `/api/users/${adminId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { role: "tecnico" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("complete de OT no acepta checklist de otra OT (IDOR)", async () => {
    const mkWo = async (desc: string) => {
      const r = await app.inject({ method: "POST", url: "/api/work-orders", headers: { authorization: `Bearer ${token}` }, payload: { equipmentId: equipId, type: "correctiva", description: desc, source: "manual", assignedTo: null, resolution: null, cost: null, hours: null } });
      expect(r.statusCode).toBe(201);
      return r.json().id as number;
    };
    const wo1 = await mkWo("OT-A 8b");
    const wo2 = await mkWo("OT-B 8b");
    const ch2 = await app.inject({ method: "POST", url: `/api/work-orders/${wo2}/checks`, headers: { authorization: `Bearer ${token}` }, payload: { label: "paso de OT-B" } });
    expect(ch2.statusCode).toBe(201);
    wo2CheckId = ch2.json().id as number;
    wo1Id = wo1;

    const bad = await app.inject({
      method: "POST",
      url: `/api/work-orders/${wo1}/complete`,
      headers: { authorization: `Bearer ${token}` },
      payload: { resolution: "OK", signedBy: "Tester", signatureUrl: "data:image/png;base64,SGVsbG8=", checks: [{ id: wo2CheckId, done: true }] },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("cancelar una OT ya completada → 409", async () => {
    const comp = await app.inject({
      method: "POST",
      url: `/api/work-orders/${wo1Id}/complete`,
      headers: { authorization: `Bearer ${token}` },
      payload: { resolution: "Sin incidencias", signedBy: "Tester", signatureUrl: "data:image/png;base64,SGVsbG8=" },
    });
    expect(comp.statusCode).toBe(200);
    const cancel = await app.inject({ method: "POST", url: `/api/work-orders/${wo1Id}/cancel`, headers: { authorization: `Bearer ${token}` }, payload: { reason: "no era" } });
    expect(cancel.statusCode).toBe(409);
  });

  it("aviso público rechaza reportedBy de más de 60 caracteres", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/public/aviso",
      remoteAddress: ip(62),
      payload: { equipmentId: 99999, reportedBy: "x".repeat(80), description: "Test límite longitud" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("CORS no refleja orígenes arbitrarios", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health", headers: { origin: "https://evil.example" } });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    const local = await app.inject({ method: "GET", url: "/api/health", headers: { origin: "http://localhost:5173" } });
    expect(local.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("SMTP: la contraseña viaja enmascarada en GET y PUT y se conserva al reenviarla", async () => {
    const smtp = { host: "smtp.example.com", port: 587, user: "u", pass: "secreto123", from: "a@example.com", secure: false };
    const put = await app.inject({ method: "PUT", url: "/api/settings", headers: { authorization: `Bearer ${token}` }, payload: { smtp } });
    expect(put.statusCode).toBe(200);
    expect(put.json().smtp.pass).toBe("********");
    const get = await app.inject({ method: "GET", url: "/api/settings", headers: { authorization: `Bearer ${token}` } });
    expect(get.statusCode).toBe(200);
    expect(get.json().smtp.pass).toBe("********");
    const put2 = await app.inject({ method: "PUT", url: "/api/settings", headers: { authorization: `Bearer ${token}` }, payload: { smtp: { ...smtp, pass: "********" } } });
    expect(put2.statusCode).toBe(200);
    expect(put2.json().smtp.pass).toBe("********");
  });

  it("enfermeria no puede descargar adjuntos de órdenes de trabajo", async () => {
    // Crear una usuaria de enfermería y obtener token
    const hash = await bcrypt.hash("nurse123", 4);
    db.insert(users).values({ name: "Enf Test", username: "enf8b", email: "enf8b@test.local", passwordHash: hash, role: "enfermeria", active: true, centerId: 1, createdAt: new Date().toISOString() }).run();
    const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(63), payload: { email: "enf8b@test.local", password: "nurse123" } });
    const tokenN = login.json().token as string;

    // Subir adjunto de tipo work_order (solo admin/tecnico)
    const upReq = multipart({ entityType: "work_order", entityId: String(wo1Id) }, { name: "doc.png", mime: "image/png", data: VALID_PNG });
    const up = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { authorization: `Bearer ${token}`, "content-type": upReq.contentType },
      payload: upReq.body,
    });
    expect(up.statusCode).toBe(201);
    const url = up.json().url as string;

    const asNurse = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${tokenN}` } });
    expect(asNurse.statusCode).toBe(403);
    const asAdmin = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });
    expect(asAdmin.statusCode).toBe(200);
  });
});