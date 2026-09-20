import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { contracts, equipment } from "../db/schema.ts";
import { contractInputSchema } from "@biomed/shared";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";

export async function contractRoutes(app: FastifyInstance) {
  app.get("/api/contracts", { preHandler: requireRole("admin", "tecnico") }, async () => {
    const rows = db.select({
      id: contracts.id,
      supplier: contracts.supplier,
      type: contracts.type,
      equipmentId: contracts.equipmentId,
      equipmentName: equipment.name,
      description: contracts.description,
      startDate: contracts.startDate,
      endDate: contracts.endDate,
      annualCost: contracts.annualCost,
      notes: contracts.notes,
      createdAt: contracts.createdAt,
    }).from(contracts).leftJoin(equipment, eq(contracts.equipmentId, equipment.id)).all();

    return rows.map((r) => {
      const end = r.endDate ? new Date(r.endDate).getTime() : null;
      const today = Date.now();
      const state = end == null ? "indefinido" : end < today ? "vencido" : end - today < 60 * 24 * 3600 * 1000 ? "proximo" : "vigente";
      return { ...r, state };
    }).sort((a, b) => (b.endDate ?? "9999").localeCompare(a.endDate ?? "9999"));
  });

  app.post("/api/contracts", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = contractInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db.insert(contracts).values({ ...body.data, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "contrato_creado", "contract", row.id, { supplier: row.supplier, type: row.type });
    return reply.code(201).send(row);
  });

  app.put("/api/contracts/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = contractInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(contracts).where(eq(contracts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Contrato no encontrado" });
    const row = db.update(contracts).set(body.data).where(eq(contracts.id, id)).returning().get();
    audit(req.authUser!.name, "contrato_editado", "contract", id, { supplier: row.supplier });
    return row;
  });

  app.delete("/api/contracts/:id", { preHandler: requireRole("admin") }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    db.delete(contracts).where(eq(contracts.id, id)).run();
    audit(req.authUser!.name, "contrato_eliminado", "contract", id);
    return { ok: true };
  });
}