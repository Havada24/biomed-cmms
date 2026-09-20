import type { FastifyInstance } from "fastify";
import { and, eq, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now, addDays } from "../db/client.ts";
import { equipment, workOrders, testResults, serviceRequests, pmSchedules } from "../db/schema.ts";
import { equipmentInputSchema } from "@biomed/shared";
import { requireAuth, requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";

export async function equipmentRoutes(app: FastifyInstance) {
  // Listado con búsqueda y filtros
  app.get("/api/equipment", { preHandler: requireAuth }, async (req) => {
    const q = z.object({
      q: z.string().optional(),
      department: z.string().optional(),
      status: z.string().optional(),
      riskClass: z.string().optional(),
    }).parse(req.query);

    const conds = [];
    if (q.q) {
      const p = `%${q.q.toLowerCase()}%`;
      conds.push(
        or(
          like(sql`lower(${equipment.name})`, p),
          like(sql`lower(${equipment.brand})`, p),
          like(sql`lower(${equipment.model})`, p),
          like(sql`lower(${equipment.serial})`, p),
          like(sql`lower(${equipment.inventoryNo})`, p)
        )!
      );
    }
    if (q.department) conds.push(eq(equipment.department, q.department));
    if (q.status) conds.push(eq(equipment.status, q.status as never));
    if (q.riskClass) conds.push(eq(equipment.riskClass, q.riskClass as never));

    const rows = conds.length ? db.select().from(equipment).where(and(...conds)).all() : db.select().from(equipment).all();
    return rows.sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name));
  });

  // Departamentos disponibles (para filtros)
  app.get("/api/equipment/departments", { preHandler: requireAuth }, async () => {
    const rows = db.select({ department: equipment.department }).from(equipment).all();
    return [...new Set(rows.map((r) => r.department))].sort();
  });

  app.get("/api/equipment/:id", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Equipo no encontrado" });
    return row;
  });

  // Historial completo de un equipo: OTs + tests + avisos
  app.get("/api/equipment/:id/history", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const eqRow = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!eqRow) return reply.code(404).send({ error: "Equipo no encontrado" });
    const workOrdersRows = db.select().from(workOrders).where(eq(workOrders.equipmentId, id)).all();
    const tests = db.select().from(testResults).where(eq(testResults.equipmentId, id)).all();
    const requests = db.select().from(serviceRequests).where(eq(serviceRequests.equipmentId, id)).all();
    return {
      equipment: eqRow,
      workOrders: workOrdersRows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      tests: tests.sort((a, b) => b.testedAt.localeCompare(a.testedAt)),
      requests: requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  });

  // Expediente completo (informe de auditoría / certificado de vida del equipo)
  app.get("/api/equipment/:id/report", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const eqRow = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!eqRow) return reply.code(404).send({ error: "Equipo no encontrado" });

    const wos = db.select().from(workOrders).where(eq(workOrders.equipmentId, id)).all();
    const tests = db.select().from(testResults).where(eq(testResults.equipmentId, id)).all();
    const requests = db.select().from(serviceRequests).where(eq(serviceRequests.equipmentId, id)).all();
    const pms = db
      .select({ id: pmSchedules.id, equipmentId: pmSchedules.equipmentId, equipmentName: equipment.name, title: pmSchedules.title, intervalDays: pmSchedules.intervalDays, lastRun: pmSchedules.lastRun, nextDue: pmSchedules.nextDue, templateChecks: pmSchedules.templateChecks })
      .from(pmSchedules)
      .innerJoin(equipment, eq(pmSchedules.equipmentId, equipment.id))
      .where(eq(pmSchedules.equipmentId, id))
      .all();

    const completed = wos.filter((w) => w.closedAt);
    const nextPm = pms.filter((p) => p.nextDue).sort((a, b) => a.nextDue.localeCompare(b.nextDue))[0];

    return {
      equipment: eqRow,
      pm: pms,
      workOrders: wos.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      tests: tests.sort((a, b) => b.testedAt.localeCompare(a.testedAt)),
      requests: requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      totals: {
        cost: completed.reduce((acc, w) => acc + (w.cost ?? 0), 0),
        hours: wos.reduce((acc, w) => acc + (w.hours ?? 0), 0),
        lastWorkAt: completed.map((w) => w.closedAt).sort().reverse()[0] ?? null,
        nextPmDue: nextPm?.nextDue ?? null,
      },
    };
  });

  app.post("/api/equipment", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = equipmentInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db.insert(equipment).values({ ...body.data, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "equipo_creado", "equipment", row.id, { name: row.name, inventoryNo: row.inventoryNo });
    return reply.code(201).send(row);
  });

  app.put("/api/equipment/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = equipmentInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Equipo no encontrado" });
    const row = db.update(equipment).set({ ...body.data }).where(eq(equipment.id, id)).returning().get();
    audit(req.authUser!.name, "equipo_editado", "equipment", id, { name: row.name });
    return row;
  });

  app.delete("/api/equipment/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Equipo no encontrado" });
    db.delete(equipment).where(eq(equipment.id, id)).run();
    audit(req.authUser!.name, "equipo_eliminado", "equipment", id, { name: existing.name });
    return { ok: true };
  });
}