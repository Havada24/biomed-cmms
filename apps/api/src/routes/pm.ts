import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now, addDays } from "../db/client.ts";
import { equipment, pmSchedules, woChecklistItems, workOrders } from "../db/schema.ts";
import { pmScheduleInputSchema } from "@biomed/shared";
import { requireAuth, requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";

function pmState(nextDue: string): "al_dia" | "proximo" | "vencido" {
  const due = new Date(nextDue).getTime();
  const today = Date.now();
  if (due < today) return "vencido";
  if (due - today < 7 * 24 * 3600 * 1000) return "proximo";
  return "al_dia";
}

export async function pmRoutes(app: FastifyInstance) {
  app.get("/api/pm", { preHandler: requireAuth }, async () => {
    const rows = db.select({
      id: pmSchedules.id,
      equipmentId: pmSchedules.equipmentId,
      equipmentName: equipment.name,
      inventoryNo: equipment.inventoryNo,
      department: equipment.department,
      title: pmSchedules.title,
      intervalDays: pmSchedules.intervalDays,
      lastRun: pmSchedules.lastRun,
      nextDue: pmSchedules.nextDue,
      templateChecks: pmSchedules.templateChecks,
    }).from(pmSchedules).innerJoin(equipment, eq(pmSchedules.equipmentId, equipment.id)).all();

    return rows
      .map((r) => ({ ...r, state: pmState(r.nextDue) }))
      .sort((a, b) => a.nextDue.localeCompare(b.nextDue));
  });

  app.post("/api/pm", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = pmScheduleInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const eqRow = db.select().from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
    if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
    const row = db
      .insert(pmSchedules)
      .values({ ...body.data, lastRun: null, nextDue: addDays(now(), body.data.intervalDays) })
      .returning()
      .get();
    return reply.code(201).send(row);
  });

  app.put("/api/pm/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = pmScheduleInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(pmSchedules).where(eq(pmSchedules.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Plan PM no encontrado" });
    const row = db.update(pmSchedules).set({ ...body.data }).where(eq(pmSchedules.id, id)).returning().get();
    return row;
  });

  // Ejecutar PM ahora: registra ejecución y genera OT preventiva
  app.post("/api/pm/:id/run", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const sched = db.select().from(pmSchedules).where(eq(pmSchedules.id, id)).get();
    if (!sched) return reply.code(404).send({ error: "Plan PM no encontrado" });

    const today = now();
    db.update(pmSchedules)
      .set({ lastRun: today, nextDue: addDays(today, sched.intervalDays) })
      .where(eq(pmSchedules.id, id))
      .run();

    const eqRow = db.select().from(equipment).where(eq(equipment.id, sched.equipmentId)).get();
    const wo = db
      .insert(workOrders)
      .values({
        equipmentId: sched.equipmentId,
        type: "preventiva",
        status: "pendiente",
        priority: eqRow?.riskClass === "alto" ? "alta" : "media",
        assignedTo: null,
        openedBy: "Sistema PM",
        description: `${sched.title}\nComprobaciones: ${sched.templateChecks.join(" · ")}`,
        resolution: null,
        cost: null,
        hours: null,
        source: "pm",
        createdAt: today,
        closedAt: null,
        pmScheduleId: sched.id,
      })
      .returning()
      .get();

    // El checklist de la OT se copia desde las comprobaciones del PM
    if (sched.templateChecks.length > 0) {
      db.insert(woChecklistItems)
        .values(sched.templateChecks.map((label) => ({ workOrderId: wo.id, label, done: false, note: null })))
        .run();
    }

    audit(req.authUser!.name, "pm_ejecutado", "pm_schedule", id, { workOrderId: wo.id, title: sched.title });
    return { schedule: { ...sched, lastRun: today, nextDue: addDays(today, sched.intervalDays) }, workOrderId: wo.id };
  });
}