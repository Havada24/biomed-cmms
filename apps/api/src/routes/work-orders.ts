import type { FastifyInstance } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { equipment, workOrders } from "../db/schema.ts";
import { workOrderInputSchema, WORK_ORDER_STATUS } from "@biomed/shared";
import { requireAuth, requireRole } from "../auth.ts";

export async function workOrderRoutes(app: FastifyInstance) {
  app.get("/api/work-orders", { preHandler: requireAuth }, async (req) => {
    const q = z.object({
      status: z.string().optional(),
      type: z.string().optional(),
      equipmentId: z.coerce.number().int().optional(),
    }).parse(req.query);

    const base = db.select({
      id: workOrders.id,
      equipmentId: workOrders.equipmentId,
      type: workOrders.type,
      status: workOrders.status,
      priority: workOrders.priority,
      assignedTo: workOrders.assignedTo,
      openedBy: workOrders.openedBy,
      description: workOrders.description,
      resolution: workOrders.resolution,
      cost: workOrders.cost,
      hours: workOrders.hours,
      source: workOrders.source,
      createdAt: workOrders.createdAt,
      closedAt: workOrders.closedAt,
      equipmentName: equipment.name,
    }).from(workOrders).innerJoin(equipment, eq(workOrders.equipmentId, equipment.id));

    const conds = [];
    if (q.status) conds.push(eq(workOrders.status, q.status as never));
    if (q.type) conds.push(eq(workOrders.type, q.type as never));
    if (q.equipmentId) conds.push(eq(workOrders.equipmentId, q.equipmentId));

    const rows = conds.length ? base.where(and(...conds)).all() : base.all();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  app.post("/api/work-orders", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = workOrderInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const eqRow = db.select().from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
    if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
    const row = db
      .insert(workOrders)
      .values({
        ...body.data,
        status: body.data.status ?? "pendiente",
        priority: body.data.priority ?? "media",
        source: body.data.source ?? "manual",
        openedBy: req.authUser!.name,
        createdAt: now(),
      })
      .returning()
      .get();
    return reply.code(201).send(row);
  });

  app.patch("/api/work-orders/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        status: z.enum(WORK_ORDER_STATUS).optional(),
        assignedTo: z.string().nullable().optional(),
        resolution: z.string().nullable().optional(),
        cost: z.number().nonnegative().nullable().optional(),
        hours: z.number().nonnegative().nullable().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(workOrders).where(eq(workOrders.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "OT no encontrada" });

    const closed = body.data.status === "completada" || body.data.status === "cancelada";
    const row = db
      .update(workOrders)
      .set({ ...body.data, closedAt: closed ? (existing.closedAt ?? now()) : null })
      .where(eq(workOrders.id, id))
      .returning()
      .get();
    return row;
  });

  app.get("/api/work-orders/:id", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select({
      id: workOrders.id,
      equipmentId: workOrders.equipmentId,
      type: workOrders.type,
      status: workOrders.status,
      priority: workOrders.priority,
      assignedTo: workOrders.assignedTo,
      openedBy: workOrders.openedBy,
      description: workOrders.description,
      resolution: workOrders.resolution,
      cost: workOrders.cost,
      hours: workOrders.hours,
      source: workOrders.source,
      createdAt: workOrders.createdAt,
      closedAt: workOrders.closedAt,
      equipmentName: equipment.name,
    }).from(workOrders).innerJoin(equipment, eq(workOrders.equipmentId, equipment.id)).where(eq(workOrders.id, id)).get();
    if (!row) return reply.code(404).send({ error: "OT no encontrada" });
    return row;
  });
}