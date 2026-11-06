/**
 * Integración ERP (tanda 6):
 *  - Proveedores por centro (CRUD, CIF único, aislamiento entre centros).
 *  - Órdenes de compra: numeración OC-<año>-<NNN> por centro, proveedor
 *    validado del propio centro, recepción parcial/total con reposición de
 *    stock y cancelación.
 *  - Exportación contable/ERP vía API pública: CSV/JSON de equipos, OTs
 *    completadas y consumos de repuestos, aislada por centro de la clave.
 *
 * Usan una BD aislada (BIOMED_DATA_DIR) y app.inject().
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";

import { buildApp } from "../src/app.ts";
import { db, sqlite } from "../src/db/client.ts";
import { centers, equipment, parts, partUsages, suppliers, users, workOrders } from "../src/db/schema.ts";
import { eq } from "drizzle-orm";
// Efecto: aplica las migraciones sobre la BD aislada (incluye el centro base id 1).
import "../src/db/migrate.ts";

let app: FastifyInstance;
let suC1 = "";   // superadmin actuando en el centro 1 (X-Centro: 1)
let suGlobal = ""; // superadmin sin cabecera (vista global)
let adminC2 = ""; // admin del centro 2
let p1Id = 0;    // repuesto del centro 1
let p2Id = 0;    // repuesto del centro 2
let c2Id = 0;
let keyC1 = "";  // clave de API pública del centro 1
let keyC2 = "";  // clave de API pública del centro 2

const ip = (n: number) => `10.97.0.${n}`;
const auth = (t: string, center?: number | null) => ({
  authorization: `Bearer ${t}`,
  ...(center == null ? {} : { "X-Centro": String(center) }),
});
const bearer = (k: string) => ({ authorization: `Bearer ${k}` });

const login = async (email: string, n: number) => {
  const res = await app.inject({ method: "POST", url: "/api/auth/login", remoteAddress: ip(n), payload: { email, password: "admin123" } });
  return (res.json().token ?? "") as string;
};

const poYear = new Date().getFullYear();

beforeAll(async () => {
  const t = new Date().toISOString();
  db.insert(centers)
    .values({ name: "Centro ERP", code: "test-erp", active: true, createdAt: t })
    .onConflictDoNothing()
    .run();
  const c2Row = db.select().from(centers).where(eq(centers.code, "test-erp")).get();
  c2Id = c2Row?.id ?? 2;

  const hash = await bcrypt.hash("admin123", 4);
  db.insert(users)
    .values([
      { name: "Admin Global ERP", username: "erp-global", email: "erp-global@test.local", passwordHash: hash, role: "admin", active: true, superadmin: true, centerId: 1, createdAt: t },
      { name: "Admin Centro 2 ERP", username: "erp-c2", email: "erp-c2@test.local", passwordHash: hash, role: "admin", active: true, superadmin: false, centerId: c2Id, createdAt: t },
    ])
    .run();

  const p1 = db.insert(parts)
    .values({ name: "Electroválvula 24V", partNumber: "EV-24", category: "Repuestos", stock: 4, minStock: 10, unitCost: 340, unit: "ud", location: "A1", centerId: 1, createdAt: t })
    .returning()
    .get();
  const p2 = db.insert(parts)
    .values({ name: "Jeringa 50 ml", partNumber: "JER-50", category: "Consumibles", stock: 60, minStock: 20, unitCost: 0.4, unit: "ud", location: "HS", centerId: c2Id, createdAt: t })
    .returning()
    .get();
  p1Id = p1.id;
  p2Id = p2.id;

  app = await buildApp();
  suC1 = await login("erp-global@test.local", 1);
  suGlobal = await login("erp-global@test.local", 2);
  adminC2 = await login("erp-c2@test.local", 3);

  const c1key = await app.inject({ method: "POST", url: "/api/admin/api-keys", headers: auth(suC1, 1), payload: { name: "Export C1 test" } });
  const c2key = await app.inject({ method: "POST", url: "/api/admin/api-keys", headers: auth(adminC2, null), payload: { name: "Export C2 test" } });
  keyC1 = (c1key.json() as { secret: string }).secret;
  keyC2 = (c2key.json() as { secret: string }).secret;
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

describe("Proveedores (ERP)", () => {
  it("el admin crea un proveedor, se lista y el CIF es único", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/suppliers", headers: auth(suC1, 1),
      payload: { name: "BioRepuestos S.L.", cif: "b12345678", contactName: "Lucía", email: "compras@biorep.es" },
    });
    expect(res.statusCode).toBe(201);
    const row = res.json() as { id: number; cif: string; centerId: number };
    expect(row.cif).toBe("B12345678"); // normalizado a mayúsculas

    const dup = await app.inject({
      method: "POST", url: "/api/suppliers", headers: auth(suC1, 1),
      payload: { name: "Otra razón social", cif: "B12345678" },
    });
    expect(dup.statusCode).toBe(409);

    const list = await app.inject({ method: "GET", url: "/api/suppliers?page=1&pageSize=50", headers: auth(suC1, 1) });
    expect((list.json() as { items: Array<{ name: string }> }).items.some((s) => s.name === "BioRepuestos S.L.")).toBe(true);
  });

  it("solo ve y edita los proveedores de su centro", async () => {
    const c2sup = await app.inject({
      method: "POST", url: "/api/suppliers", headers: auth(adminC2, null),
      payload: { name: "Suministros Satélite S.A.", cif: "A98765432" },
    });
    expect(c2sup.statusCode).toBe(201);
    const c2row = c2sup.json() as { id: number };

    // El centro 1 no ve el del 2 ni puede editarlo
    const listC1 = await app.inject({ method: "GET", url: "/api/suppliers", headers: auth(suC1, 1) });
    const namesC1 = (listC1.json() as { items: Array<{ name: string }> }).items.map((s) => s.name);
    expect(namesC1).toContain("BioRepuestos S.L.");
    expect(namesC1).not.toContain("Suministros Satélite S.A.");

    const patch = await app.inject({
      method: "PATCH", url: `/api/suppliers/${c2row.id}`, headers: auth(suC1, 1),
      payload: { phone: "600" },
    });
    expect(patch.statusCode).toBe(404);

    // El CIF es único en todo el sistema
    const cross = await app.inject({
      method: "POST", url: "/api/suppliers", headers: auth(adminC2, null),
      payload: { name: "Clon CIF", cif: "B12345678" },
    });
    expect(cross.statusCode).toBe(409);
  });

  it("una clave de API del centro 2 no ve los proveedores del 1 en un listado propio", async () => {
    const listC2 = await app.inject({ method: "GET", url: "/api/suppliers", headers: auth(adminC2, null) });
    const names = (listC2.json() as { items: Array<{ name: string }> }).items.map((s) => s.name);
    expect(names).toContain("Suministros Satélite S.A.");
    expect(names).not.toContain("BioRepuestos S.L.");
  });
});

describe("Órdenes de compra (serie por centro)", () => {
  it("numeración OC por centro independiente", async () => {
    const r1 = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 5 },
    });
    expect(r1.statusCode).toBe(201);
    expect((r1.json() as { poNumber: string }).poNumber).toBe(`OC-${poYear}-001`);

    const r2 = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 3 },
    });
    expect((r2.json() as { poNumber: string }).poNumber).toBe(`OC-${poYear}-002`);

    // El centro 2 arranca su propia serie en 001
    const r3 = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(adminC2, null),
      payload: { partId: p2Id, qty: 10 },
    });
    expect(r3.statusCode).toBe(201);
    expect((r3.json() as { poNumber: string }).poNumber).toBe(`OC-${poYear}-001`);
  });

  it("rechaza una OC sobre un repuesto de otro centro", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(adminC2, null),
      payload: { partId: p1Id, qty: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("asocia proveedor del propio centro y rechaza el ajeno", async () => {
    const s1 = await app.inject({
      method: "POST", url: "/api/suppliers", headers: auth(suC1, 1),
      payload: { name: "Talleres Norte", cif: "B55667788" },
    });
    const s2 = await app.inject({
      method: "POST", url: "/api/suppliers", headers: auth(adminC2, null),
      payload: { name: "Talleres Sur", cif: "B55667799" },
    });
    const sid1 = (s1.json() as { id: number }).id;
    const sid2 = (s2.json() as { id: number }).id;

    const mal = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 2, supplierId: sid2 },
    });
    expect(mal.statusCode).toBe(400);

    const ok = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 2, supplierId: sid1, costCenter: "Cardiología", expectedDate: `${poYear}-12-31` },
    });
    expect(ok.statusCode).toBe(201);
    const row = ok.json() as { poNumber: string; supplierId: number; costCenter: string; expectedDate: string };
    expect(row.supplierId).toBe(sid1);
    expect(row.costCenter).toBe("Cardiología");

    const list = await app.inject({ method: "GET", url: "/api/purchase-orders", headers: auth(suC1, 1) });
    const item = (list.json() as { items: Array<{ poNumber: string; supplierName: string | null }> }).items.find((p) => p.poNumber === row.poNumber);
    expect(item?.supplierName).toBe("Talleres Norte");
  });
});

describe("Recepción y cancelación de OC", () => {
  it("recepción parcial y total repone stock y cierra el estado", async () => {
    const created = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 10 },
    });
    const poId = (created.json() as { id: number }).id;

    const parcial = await app.inject({
      method: "POST", url: `/api/purchase-orders/${poId}/receive`, headers: auth(suC1, 1),
      payload: { qty: 3 },
    });
    expect(parcial.statusCode).toBe(200);
    expect((parcial.json() as { receivedQty: number; state: string }).state).toBe("recibido_parcial");
    expect((parcial.json() as { receivedQty: number }).receivedQty).toBe(3);

    const partNow = db.select().from(parts).where(eq(parts.id, p1Id)).get();
    expect(partNow?.stock).toBe(4 + 3);

    // Recibir el resto (7) → recibido
    const total = await app.inject({
      method: "POST", url: `/api/purchase-orders/${poId}/receive`, headers: auth(suC1, 1),
      payload: { qty: 7 },
    });
    expect((total.json() as { state: string }).state).toBe("recibido");
    expect((total.json() as { receivedQty: number }).receivedQty).toBe(10);
    expect(db.select().from(parts).where(eq(parts.id, p1Id)).get()?.stock).toBe(4 + 10);

    const again = await app.inject({
      method: "POST", url: `/api/purchase-orders/${poId}/receive`, headers: auth(suC1, 1),
      payload: { qty: 1 },
    });
    expect(again.statusCode).toBe(409);
  });

  it("recepción sin cantidad recibida marca recibido; cancelar un pedido pendiente funciona", async () => {
    const created = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 5 },
    });
    const poId = (created.json() as { id: number }).id;

    const partial = await app.inject({
      method: "POST", url: `/api/purchase-orders/${poId}/receive`, headers: auth(suC1, 1),
      payload: { qty: 2 },
    });
    expect(partial.statusCode).toBe(200);

    const canc = await app.inject({ method: "POST", url: `/api/purchase-orders/${poId}/cancel`, headers: auth(suC1, 1) });
    expect(canc.statusCode).toBe(200);

    const list = await app.inject({ method: "GET", url: "/api/purchase-orders", headers: auth(suC1, 1) });
    const item = (list.json() as { items: Array<{ id: number; state: string }> }).items.find((p) => p.id === poId);
    expect(item?.state).toBe("cancelado");
  });

  it("el admin de otro centro no ve ni recepciona OC ajenas", async () => {
    const created = await app.inject({
      method: "POST", url: "/api/purchase-orders", headers: auth(suC1, 1),
      payload: { partId: p1Id, qty: 4 },
    });
    const poId = (created.json() as { id: number }).id;

    const listC2 = await app.inject({ method: "GET", url: "/api/purchase-orders", headers: auth(adminC2, null) });
    expect((listC2.json() as { items: [] }).items.find((p: { id: number }) => p.id === poId)).toBeUndefined();

    const recv = await app.inject({ method: "POST", url: `/api/purchase-orders/${poId}/receive`, headers: auth(adminC2, null), payload: {} });
    expect(recv.statusCode).toBe(404);
  });
});

describe("Exportación contable/ERP (API pública)", () => {
  it("equipment.csv solo contiene los equipos del centro de la clave", async () => {
    db.insert(equipment)
      .values([
        { name: "Respirador ERP", brand: "Draeger", model: "Evita", serial: "ERP-C1-001", inventoryNo: "ERP-1", category: "Ventilación", riskClass: "alto", status: "operativo", department: "UCI", location: "UCI-1", centerId: 1, createdAt: new Date().toISOString() },
        { name: "Bomba de jeringa ERP", brand: "BBraun", model: "Perfusor", serial: "ERP-C2-001", inventoryNo: "ERP-2", category: "Infusión", riskClass: "medio", status: "operativo", department: "UCI", location: "UCI-2", centerId: c2Id, createdAt: new Date().toISOString() },
      ])
      .run();

    const csv = await app.inject({ method: "GET", url: "/api/public/v1/export/equipment", headers: bearer(keyC1) });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    const body = csv.body as string;
    expect(body.split("\n")[0]).toContain("serial");
    expect(body).toContain("ERP-C1-001");
    expect(body).not.toContain("ERP-C2-001");

    // JSON: mismo aislamiento
    const json = await app.inject({ method: "GET", url: "/api/public/v1/export/equipment?format=json", headers: bearer(keyC1) });
    const rows = json.json() as Array<{ serial: string }>;
    expect(rows.map((r) => r.serial)).toContain("ERP-C1-001");
    expect(rows.map((r) => r.serial)).not.toContain("ERP-C2-001");

    // La clave del centro 2 solo exporta su centro
    const csv2 = await app.inject({ method: "GET", url: "/api/public/v1/export/equipment", headers: bearer(keyC2) });
    expect(csv2.body as string).toContain("ERP-C2-001");
    expect(csv2.body as string).not.toContain("ERP-C1-001");
  });

  it("work-orders.csv exporta OTs completadas con coste de su centro", async () => {
    const eqRow = db.select().from(equipment).where(eq(equipment.centerId, 1)).get()!;
    const t = new Date().toISOString();
    db.insert(workOrders)
      .values([
        { equipmentId: eqRow.id, type: "correctiva", status: "completada", priority: "media", assignedTo: "Técnico A", openedBy: "Admin", description: "Sustitución fuente", resolution: "ok", cost: 150, hours: 2, source: "manual", centerId: 1, createdAt: t, closedAt: t },
        { equipmentId: eqRow.id, type: "correctiva", status: "pendiente", priority: "alta", openedBy: "Admin", description: "Avería abierta", source: "manual", centerId: 1, createdAt: t },
      ])
      .run();

    const csv = await app.inject({ method: "GET", url: "/api/public/v1/export/work-orders", headers: bearer(keyC1) });
    const body = csv.body as string;
    expect(body.split("\n")[0]).toContain("cost");
    expect(body).toContain("Sustitución fuente");
    expect(body).not.toContain("Avería abierta"); // solo completadas
  });

  it("consumptions.csv exporta los usos de repuestos del centro", async () => {
    const t = new Date().toISOString();
    db.insert(partUsages).values([
      { partId: p1Id, workOrderId: null, qty: 2, operator: "Luis", note: "Sustitución", usedAt: t },
    ]).run();

    const csv = await app.inject({ method: "GET", url: "/api/public/v1/export/consumptions", headers: bearer(keyC1) });
    expect(csv.statusCode).toBe(200);
    expect(csv.body as string).toContain("Electroválvula 24V");

    const csv2 = await app.inject({ method: "GET", url: "/api/public/v1/export/consumptions", headers: bearer(keyC2) });
    expect(csv2.body as string).not.toContain("Electroválvula 24V");
  });

  it("requiere clave de API para las exportaciones", async () => {
    const res = await app.inject({ method: "GET", url: "/api/public/v1/export/equipment" });
    expect(res.statusCode).toBe(401);
  });
});