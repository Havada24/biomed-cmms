import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { equipment, parts, partUsages, workOrders } from "../db/schema.ts";
import { partInputSchema, partUsageSchema } from "@biomed/shared";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { notifyInApp } from "../lib/notify.ts";

export async function partRoutes(app: FastifyInstance) {
  // Listado de repuestos con stock y alerta de mínimo
  app.get("/api/parts", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z.object({ low: z.enum(["true", "false"]).transform((v) => v === "true").optional() }).parse(req.query);
    const rows = db.select().from(parts).all();
    const mapped = rows.map((r) => ({ ...r, lowStock: r.stock <= r.minStock }));
    return mapped
      .filter((r) => !q.low || r.lowStock)
      .sort((a, b) => (a.stock - a.minStock) - (b.stock - b.minStock));
  });

  app.post("/api/parts", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = partInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db.insert(parts).values({ ...body.data, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "repuesto_creado", "part", row.id, { name: row.name, stock: row.stock });
    return reply.code(201).send(row);
  });

  app.put("/api/parts/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = partInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Repuesto no encontrado" });
    const row = db.update(parts).set(body.data).where(eq(parts.id, id)).returning().get();
    audit(req.authUser!.name, "repuesto_editado", "part", id, { name: row.name, stock: row.stock });
    return row;
  });

  // Registrar consumo de repuestos (vinculable a OT/equipo)
  app.post("/api/parts/:id/usage", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        qty: z.number().int().positive(),
        workOrderId: z.number().int().nullable().optional(),
        equipmentId: z.number().int().nullable().optional(),
        note: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (body.data.qty > part.stock) {
      return reply.code(409).send({ error: `Stock insuficiente: hay ${part.stock} ${part.unit} disponible(s)` });
    }

    const row = db
      .insert(partUsages)
      .values({
        partId: id,
        workOrderId: body.data.workOrderId ?? null,
        equipmentId: body.data.equipmentId ?? null,
        qty: body.data.qty,
        operator: req.authUser!.name,
        note: body.data.note ?? null,
        usedAt: now(),
      })
      .returning()
      .get();

    db.update(parts).set({ stock: part.stock - body.data.qty }).where(eq(parts.id, id)).run();
    audit(req.authUser!.name, "repuesto_consumido", "part", id, { qty: body.data.qty, workOrderId: body.data.workOrderId, remaining: part.stock - body.data.qty });

    // Alerta in-app inmediata si el stock queda bajo el mínimo
    if (part.stock - body.data.qty < part.minStock) {
      notifyInApp("repuesto_bajo_minimo", `Repuesto bajo mínimo: ${part.name}`, `Stock: ${part.stock - body.data.qty} ${part.unit} · mínimo ${part.minStock} ${part.unit}`, ["tecnico", "admin"]);
    }

    return reply.code(201).send({ usage: row, remaining: part.stock - body.data.qty, partName: part.name });
  });

  // Entrada de stock (reposición)
  app.post("/api/parts/:id/restock", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ qty: z.number().int().positive() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Cantidad inválida" });
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    const row = db.update(parts).set({ stock: part.stock + body.data.qty }).where(eq(parts.id, id)).returning().get();
    audit(req.authUser!.name, "repuesto_reponido", "part", id, { qty: body.data.qty, stock: row.stock });
    return row;
  });

  app.delete("/api/parts/:id", { preHandler: requireRole("admin") }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    db.delete(partUsages).where(eq(partUsages.partId, id)).run();
    db.delete(parts).where(eq(parts.id, id)).run();
    audit(req.authUser!.name, "repuesto_eliminado", "part", id);
    return { ok: true };
  });

  // Historial de consumos con nombre de repuesto
  app.get("/api/parts/:id/usages", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    const rows = db
      .select({
        id: partUsages.id,
        partId: partUsages.partId,
        partName: parts.name,
        workOrderId: partUsages.workOrderId,
        equipmentId: partUsages.equipmentId,
        qty: partUsages.qty,
        operator: partUsages.operator,
        note: partUsages.note,
        usedAt: partUsages.usedAt,
      })
      .from(partUsages)
      .innerJoin(parts, eq(partUsages.partId, parts.id))
      .where(eq(partUsages.partId, id))
      .all();
    return rows.sort((a, b) => b.usedAt.localeCompare(a.usedAt));
  });
}