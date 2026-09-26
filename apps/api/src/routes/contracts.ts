import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { contracts, equipment, suppliers } from "../db/schema.ts";
import { contractInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/** Valida (si viene) que el proveedor exista y sea del centro efectivo. */
function validateSupplierId(supplierId: number | null | undefined, centerId: number | null): number | null {
  if (supplierId == null) return null;
  const s = db.select({ id: suppliers.id, centerId: suppliers.centerId }).from(suppliers).where(eq(suppliers.id, supplierId)).get();
  if (!s || (centerId != null && s.centerId !== centerId)) return -1;
  return s.id;
}

export async function contractRoutes(app: FastifyInstance) {
  app.get("/api/contracts", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const rows = db.select({
      id: contracts.id,
      supplier: contracts.supplier,
      supplierId: contracts.supplierId,
      supplierName: suppliers.name,
      type: contracts.type,
      equipmentId: contracts.equipmentId,
      equipmentName: equipment.name,
      description: contracts.description,
      startDate: contracts.startDate,
      endDate: contracts.endDate,
      annualCost: contracts.annualCost,
      notes: contracts.notes,
      createdAt: contracts.createdAt,
    }).from(contracts).leftJoin(equipment, eq(contracts.equipmentId, equipment.id)).leftJoin(suppliers, eq(contracts.supplierId, suppliers.id)).where(scopeByCenter(contracts.centerId, req)).all();

    return rows.map((r) => {
      const end = r.endDate ? new Date(r.endDate).getTime() : null;
      const today = Date.now();
      const state = end == null ? "indefinido" : end < today ? "vencido" : end - today < 60 * 24 * 3600 * 1000 ? "proximo" : "vigente";
      return { ...r, state };
    }).sort((a, b) => (b.endDate ?? "9999").localeCompare(a.endDate ?? "9999"));
  });

  app.post("/api/contracts", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = contractInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    if (body.data.equipmentId != null) {
      const eqRow = db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
      if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
      if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(400).send({ error: "El equipo no pertenece a este centro" });
    }
    if (validateSupplierId(body.data.supplierId, req.centerId ?? null) === -1) {
      return reply.code(400).send({ error: "El proveedor no pertenece a este centro" });
    }
    const row = db.insert(contracts).values({ ...body.data, centerId: req.centerId!, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "contrato_creado", "contract", row.id, { supplier: row.supplier, type: row.type });
    return reply.code(201).send(row);
  });

  app.put("/api/contracts/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = contractInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(contracts).where(eq(contracts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Contrato no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Contrato no encontrado" });
    if (body.data.equipmentId != null) {
      const eqRow = db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
      if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
      if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(400).send({ error: "El equipo no pertenece a este centro" });
    }
    if (validateSupplierId(body.data.supplierId, req.centerId ?? null) === -1) {
      return reply.code(400).send({ error: "El proveedor no pertenece a este centro" });
    }
    const row = db.update(contracts).set(body.data).where(eq(contracts.id, id)).returning().get();
    audit(req.authUser!.name, "contrato_editado", "contract", id, { supplier: row.supplier });
    return row;
  });

  app.delete("/api/contracts/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(contracts).where(eq(contracts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Contrato no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Contrato no encontrado" });
    db.delete(contracts).where(eq(contracts.id, id)).run();
    audit(req.authUser!.name, "contrato_eliminado", "contract", id);
    return { ok: true };
  });
}