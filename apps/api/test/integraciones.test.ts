/**
 * Tests de integraciones (tanda 4):
 *  - API pública v1: autenticación con clave (bcm_…), listados y detalle de
 *    equipos y OT, revocación (desactivación / borrado).
 *  - Webhooks: validación, creación con secreto de firma, entrega firmada
 *    (HMAC-SHA256) a un receptor HTTP local, disparo real del evento
 *    "aviso.created" (QR público) y contadores de éxito/fallo.
 *
 * Usan una BD aislada (BIOMED_DATA_DIR por worker de vitest) y app.inject().
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import http from "node:http";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";

import { buildApp } from "../src/app.ts";
import { db, sqlite } from "../src/db/client.ts";
import { users } from "../src/db/schema.ts";
// Efecto: aplica las migraciones sobre la BD aislada en el arranque del test
// (mismo patrón que smoke/modulos).
import "../src/db/migrate.ts";

let app: FastifyInstance;
let token = "";
let tecnicoToken = "";
const ip = (n: number) => `10.99.0.${n}`;
const h = () => ({ authorization: `Bearer ${token}` });

beforeAll(async () => {
  const hash = await bcrypt.hash("admin123", 4);
  const techHash = await bcrypt.hash("tecnico123", 4);
  db.insert(users)
    .values([
      { name: "Admin Int", username: "int", email: "int@test.local", passwordHash: hash, role: "admin", active: true, centerId: 1, createdAt: new Date().toISOString() },
      { name: "Tecnico Int", username: "int-tec", email: "int-tec@test.local", passwordHash: techHash, role: "tecnico", active: true, centerId: 1, createdAt: new Date().toISOString() },
    ])
    .run();
  app = await buildApp();
  const login = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(1), payload: { email: "int@test.local", password: "admin123" } });
  token = login.json().token as string;
  const techLogin = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(2), payload: { email: "int-tec@test.local", password: "tecnico123" } });
  tecnicoToken = techLogin.json().token as string;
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

describe("API pública v1 · claves de acceso", () => {
  let apiKey = "";

  it("administración de claves solo para admin", async () => {
    const anon = await app.inject({ method: "GET", url: "/api/admin/api-keys" });
    expect(anon.statusCode).toBe(401);
    const tech = await app.inject({ method: "GET", url: "/api/admin/api-keys", headers: { authorization: `Bearer ${tecnicoToken}` } });
    expect(tech.statusCode).toBe(403);
  });

  it("crea una clave API y devuelve el secreto bcm_ una sola vez", async () => {
    const res = await app.inject({ method: "POST", url: "/api/admin/api-keys", headers: h(), payload: { name: "HIS laboratorio" } });
    expect(res.statusCode).toBe(201);
    apiKey = res.json().secret as string;
    expect(apiKey).toMatch(/^bcm_[0-9a-f]{48}$/);
    // No ha quedado registro de la clave en claro
    const list = await app.inject({ method: "GET", url: "/api/admin/api-keys", headers: h() });
    const rows = list.json() as Array<{ keyPrefix: string; secret?: string }>;
    expect(rows.length).toBe(1);
    expect(rows[0].keyPrefix).toBe(apiKey.slice(0, 12));
    expect(rows[0]).not.toHaveProperty("secret");
  });

  it("rechaza peticiones sin clave o con clave incorrecta", async () => {
    const noKey = await app.inject({ method: "GET", url: "/api/public/v1/equipment" });
    expect(noKey.statusCode).toBe(401);
    const badKey = await app.inject({ method: "GET", url: "/api/public/v1/equipment", headers: { authorization: "Bearer bcm_" + "a".repeat(48) } });
    expect(badKey.statusCode).toBe(401);
  });

  it("expone el parque en modo lectura con la clave válida", async () => {
    const res = await app.inject({ method: "GET", url: "/api/public/v1/equipment", headers: { authorization: `Bearer ${apiKey}` } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.items)).toBe(true);
    expect(typeof body.total).toBe("number");
  });

  it("devuelve 404 para un equipo inexistente", async () => {
    const res = await app.inject({ method: "GET", url: "/api/public/v1/equipment/99999", headers: { authorization: `Bearer ${apiKey}` } });
    expect(res.statusCode).toBe(404);
  });

  it("expone órdenes de trabajo", async () => {
    const res = await app.inject({ method: "GET", url: "/api/public/v1/work-orders", headers: { authorization: `Bearer ${apiKey}` } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.items)).toBe(true);
  });

  it("revocación: al desactivar la clave ya no autentica", async () => {
    const list = await app.inject({ method: "GET", url: "/api/admin/api-keys", headers: h() });
    const id = (list.json() as Array<{ id: number }>)[0].id;
    await app.inject({ method: "PATCH", url: `/api/admin/api-keys/${id}`, headers: h(), payload: { active: false } });
    const res = await app.inject({ method: "GET", url: "/api/public/v1/equipment", headers: { authorization: `Bearer ${apiKey}` } });
    expect(res.statusCode).toBe(401);
    // La reactiva para el resto de tests
    await app.inject({ method: "PATCH", url: `/api/admin/api-keys/${id}`, headers: h(), payload: { active: true } });
  });

  it("revocación: al borrar la clave ya no autentica", async () => {
    const list = await app.inject({ method: "GET", url: "/api/admin/api-keys", headers: h() });
    const id = (list.json() as Array<{ id: number }>)[0].id;
    await app.inject({ method: "DELETE", url: `/api/admin/api-keys/${id}`, headers: h() });
    const res = await app.inject({ method: "GET", url: "/api/public/v1/equipment", headers: { authorization: `Bearer ${apiKey}` } });
    expect(res.statusCode).toBe(401);
  });
});

describe("webhooks · suscripciones y entrega firmada", () => {
  interface Received {
    event: string;
    signature: string;
    raw: string;
    body: { event: string; payload: Record<string, unknown>; sentAt: string };
  }
  const received: Received[] = [];
  let receiver: http.Server;
  let url = "";
  let hookId = 0;
  let hookSecret = "";

  beforeAll(async () => {
    receiver = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += String(c)));
      req.on("end", () => {
        try {
          received.push({
            event: String(req.headers["x-biomed-event"] ?? ""),
            signature: String(req.headers["x-biomed-signature"] ?? ""),
            raw,
            body: JSON.parse(raw),
          });
        } catch {
          /* cuerpo no JSON: no registrar */
        }
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => receiver.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => receiver.close(() => r()));
  });

  const waitFor = async (event: string, timeoutMs = 4000): Promise<Received | null> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const hit = received.find((r) => r.body?.event === event);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  };

  it("valida URL y evento de la suscripción", async () => {
    const badUrl = await app.inject({ method: "POST", url: "/api/admin/webhooks", headers: h(), payload: { name: "mal", url: "no-es-url", events: ["aviso.created"] } });
    expect(badUrl.statusCode).toBe(400);
    const badEvent = await app.inject({ method: "POST", url: "/api/admin/webhooks", headers: h(), payload: { name: "mal2", url, events: ["evento.desconocido"] } });
    expect(badEvent.statusCode).toBe(400);
  });

  it("crea una suscripción y devuelve el secreto de firma", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/webhooks",
      headers: h(),
      payload: { name: "Integrador BIE", url, events: ["aviso.created", "wo.completed"] },
    });
    expect(res.statusCode).toBe(201);
    const row = res.json();
    expect(row.secret).toBeTruthy();
    expect(row.events).toEqual(["aviso.created", "wo.completed"]);
    hookId = row.id as number;
    hookSecret = row.secret as string;
  });

  it("dispara evento real al crear un aviso por QR y entrega la petición firmada", async () => {
    await app.inject({
      method: "POST",
      url: "/api/equipment",
      headers: h(),
      payload: {
        name: "Bomba de infusión pública",
        brand: "BBraun",
        model: "Perfusor",
        serial: "WH-0001",
        inventoryNo: "WH-1",
        category: "Infusión",
        riskClass: "bajo",
        status: "operativo",
        department: "UCI",
        location: "UCI-1",
        gmdn: null,
        umdns: null,
        provider: null,
        purchaseDate: null,
        warrantyUntil: null,
        notes: null,
      },
    });
    await app.inject({
      method: "POST",
      url: "/api/public/aviso",
      remoteAddress: ip(3),
      payload: { equipmentId: 1, reportedBy: "J. Pérez", description: "El equipo no arranca desde esta mañana" },
    });

    const hit = await waitFor("aviso.created");
    expect(hit).not.toBeNull();
    expect(hit!.event).toBe("aviso.created");
    expect(hit!.body.payload.requestId).toBeTypeOf("number");
    expect(hit!.body.payload.source).toBe("qr_publico");

    // Firma HMAC-SHA256 verificable con el secreto de la suscripción
    const expected = createHmac("sha256", hookSecret).update(hit!.raw).digest("hex");
    expect(hit!.signature).toBe(`sha256=${expected}`);
  });

  it("contadores: la entrega correcta incrementa succeeded_count", async () => {
    const list = await app.inject({ method: "GET", url: "/api/admin/webhooks", headers: h() });
    const rows = list.json() as Array<{ id: number; succeededCount: number; failedCount: number; lastStatus: number | null }>;
    const sub = rows.find((r) => r.id === hookId);
    expect(sub?.succeededCount).toBeGreaterThanOrEqual(1);
    expect(sub?.lastStatus).toBe(204);
  });

  it("envío de prueba notifica el resultado", async () => {
    const res = await app.inject({ method: "POST", url: `/api/admin/webhooks/${hookId}/test`, headers: h() });
    expect(res.statusCode).toBe(200);
    const hit = await waitFor("test");
    expect(hit).not.toBeNull();
  });
});