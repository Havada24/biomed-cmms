import type { FastifyInstance } from "fastify";
import { and, desc, eq, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { equipment, woChecklistItems, workOrders } from "../db/schema.ts";
import { workOrderInputSchema, WORK_ORDER_STATUS } from "@biomed/shared";
import { requireAuth, requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { getFlag } from "../lib/settings.ts";
import { sendPushToAssignees } from "../lib/push.ts";
import { triggerWebhooks } from "../lib/webhooks.ts";

const woColumns = {
  id: workOrders.id,
  equipmentId: workOrders.equipmentId,
  type: workOrders.type,
  status: workOrders.status,
  priority: workOrders.priority,
  plannedDate: workOrders.plannedDate,
  assignedTo: workOrders.assignedTo,
  openedBy: workOrders.openedBy,
  description: workOrders.description,
  resolution: workOrders.resolution,
  cost: workOrders.cost,
  hours: workOrders.hours,
  source: workOrders.source,
  createdAt: workOrders.createdAt,
  closedAt: workOrders.closedAt,
  signedBy: workOrders.signedBy,
  signedAt: workOrders.signedAt,
  signatureUrl: workOrders.signatureUrl,
};

export async function workOrderRoutes(app: FastifyInstance) {
  app.get("/api/work-orders", { preHandler: requireAuth }, async (req) => {
    const q = z.object({
      status: z.string().optional(),
      type: z.string().optional(),
      equipmentId: z.coerce.number().int().optional(),
      q: z.string().optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(500).default(50),
    }).parse(req.query);

    const base = db.select({ ...woColumns, equipmentName: equipment.name }).from(workOrders).innerJoin(equipment, eq(workOrders.equipmentId, equipment.id));

    const conds = [];
    if (q.status) conds.push(eq(workOrders.status, q.status as never));
    if (q.type) conds.push(eq(workOrders.type, q.type as never));
    if (q.equipmentId) conds.push(eq(workOrders.equipmentId, q.equipmentId));
    conds.push(scopeByCenter(workOrders.centerId, req));
    if (q.q) {
      const p = `%${q.q.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conds.push(
        or(
          sql`lower(${equipment.name}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${equipment.inventoryNo}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${workOrders.description}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${workOrders.resolution}) LIKE ${p} ESCAPE '\\'`
        )!
      );
    }

    const filtered = conds.length ? base.where(and(...conds)) : base;
    // Total con count(*) sin materializar toda la tabla (paginación ligera)
    const countBase = db
      .select({ n: sql<number>`count(*)` })
      .from(workOrders)
      .innerJoin(equipment, eq(workOrders.equipmentId, equipment.id));
    const total = (conds.length ? countBase.where(and(...conds)) : countBase).get()?.n ?? 0;
    const rows = filtered
      .orderBy(desc(workOrders.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();
    return { items: rows, total, page: q.page, pageSize: q.pageSize };
  });

  app.post("/api/work-orders", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = workOrderInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const eqRow = db.select().from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
    if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
    if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(400).send({ error: "El equipo no pertenece a este centro" });
    const row = db
      .insert(workOrders)
      .values({
        ...body.data,
        status: body.data.status ?? "pendiente",
        priority: body.data.priority ?? "media",
        source: body.data.source ?? "manual",
        openedBy: req.authUser!.name,
        centerId: req.centerId!,
        createdAt: now(),
      })
      .returning()
      .get();

    // Si la OT llega con checklist inicial, la creamos
    const checks = z.array(z.object({ label: z.string().min(1) })).safeParse((req.body as { checklist?: unknown[] })?.checklist);
    if (checks.success && checks.data.length > 0) {
      db.insert(woChecklistItems).values(checks.data.map((c) => ({ workOrderId: row.id, label: c.label, done: false, note: null }))).run();
    }

    audit(req.authUser!.name, "ot_creada", "work_order", row.id, { equipmentId: row.equipmentId, type: row.type });
    if (row.assignedTo) {
      void sendPushToAssignees(row.assignedTo, {
        title: `Nueva OT #${row.id} asignada`,
        body: `${eqRow.name} · ${row.type} · prioridad ${row.priority}`,
        url: "/ordenes",
      });
    }
    return reply.code(201).send(row);
  });

  app.patch("/api/work-orders/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        status: z.enum(WORK_ORDER_STATUS).optional(),
        assignedTo: z.string().nullable().optional(),
        plannedDate: z.string().nullable().optional(),
        resolution: z.string().nullable().optional(),
        cost: z.number().nonnegative().nullable().optional(),
        hours: z.number().nonnegative().nullable().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(workOrders).where(eq(workOrders.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "OT no encontrada" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "OT no encontrada" });

    const closed = body.data.status === "completada" || body.data.status === "cancelada";
    const row = db
      .update(workOrders)
      .set({ ...body.data, closedAt: closed ? (existing.closedAt ?? now()) : null })
      .where(eq(workOrders.id, id))
      .returning()
      .get();

    if (body.data.status || body.data.assignedTo !== undefined) {
      audit(req.authUser!.name, "ot_actualizada", "work_order", id, body.data);
    }
    // Si se acaba de asignar, aviso push al técnico
    if (body.data.assignedTo && !existing.assignedTo) {
      void sendPushToAssignees(body.data.assignedTo, {
        title: `OT #${id} asignada`,
        body: `Equipo #${existing.equipmentId} · ${existing.type}`,
        url: "/ordenes",
      });
    }
    return row;
  });

  // Detalle de OT con su checklist
  app.get("/api/work-orders/:id", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select({ ...woColumns, equipmentName: equipment.name }).from(workOrders).innerJoin(equipment, eq(workOrders.equipmentId, equipment.id)).where(and(eq(workOrders.id, id), scopeByCenter(workOrders.centerId, req)!)).get();
    if (!row) return reply.code(404).send({ error: "OT no encontrada" });
    const checklist = db.select().from(woChecklistItems).where(eq(woChecklistItems.workOrderId, id)).all();
    return { ...row, checklist };
  });

  // Añadir un ítem al checklist de una OT
  app.post("/api/work-orders/:id/checks", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ label: z.string().min(1) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Descripción del paso requerida" });
    const wo = db.select().from(workOrders).where(eq(workOrders.id, id)).get();
    if (!wo) return reply.code(404).send({ error: "OT no encontrada" });
    if (req.centerId != null && wo.centerId !== req.centerId) return reply.code(404).send({ error: "OT no encontrada" });
    const row = db.insert(woChecklistItems).values({ workOrderId: id, label: body.data.label, done: false, note: null }).returning().get();
    return reply.code(201).send(row);
  });

  // Cierre con checklist + firma digital (auditable)
  app.post("/api/work-orders/:id/complete", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        resolution: z.string().min(1),
        hours: z.number().nonnegative().optional(),
        cost: z.number().nonnegative().optional(),
        signedBy: z.string().min(2),
        signatureUrl: z.string().min(10),
        checks: z.array(z.object({ id: z.number().int(), done: z.boolean(), note: z.string().nullable().optional() })).optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos incompletos para cerrar la OT", details: body.error.flatten() });
    const wo = db.select().from(workOrders).where(eq(workOrders.id, id)).get();
    if (!wo) return reply.code(404).send({ error: "OT no encontrada" });
    if (req.centerId != null && wo.centerId !== req.centerId) return reply.code(404).send({ error: "OT no encontrada" });
    if (wo.status === "completada" || wo.status === "cancelada") {
      return reply.code(409).send({ error: "La OT ya está cerrada" });
    }

    // Guardar checklist individualmente, pero solo pasos que pertenezcan a ESTA OT
    // (solo validación aquí; las escrituras se agrupan en una transacción más abajo)
    if (body.data.checks) {
      const mine = new Set(
        db.select({ id: woChecklistItems.id }).from(woChecklistItems).where(eq(woChecklistItems.workOrderId, id)).all().map((c) => c.id)
      );
      for (const c of body.data.checks) {
        if (!mine.has(c.id)) {
          return reply.code(400).send({ error: "Checklist inválido: algún paso no pertenece a esta OT" });
        }
      }
    }

    // Flag configurable: si el centro lo exige, no se puede cerrar con pasos pendientes
    if (getFlag("requerir_checklist_cierre", false, req.centerId)) {
      const allChecklist = db.select().from(woChecklistItems).where(eq(woChecklistItems.workOrderId, id)).all();
      const submittedIds = new Set((body.data.checks ?? []).map((c) => c.id));
      const pendientes = allChecklist.filter((c) => {
        if (submittedIds.has(c.id)) return !body.data.checks!.find((s) => s.id === c.id)!.done;
        return !c.done;
      });
      if (pendientes.length > 0) {
        return reply.code(400).send({
          error: "El centro exige completar el checklist antes de cerrar la OT",
          details: { pendientes: pendientes.map((c) => c.label) },
        });
      }
    }

    const closedAt = now();
    const payload = {
      workOrderId: id,
      resolution: body.data.resolution,
      hours: body.data.hours ?? null,
      cost: body.data.cost ?? null,
      signedBy: body.data.signedBy,
      signedAt: closedAt,
      checks: body.data.checks ?? null,
    };
    // Hash SHA-256 del contenido firmado: la firma queda vinculada de forma verificable
    const signedHash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");

    // Cierre atómico: checklist + estado de la OT se confirman juntos (si algo
    // falla a mitad, la OT no queda "completada" con el checklist sin guardar).
    const row = db.transaction((tx) => {
      if (body.data.checks) {
        for (const c of body.data.checks) {
          tx.update(woChecklistItems)
            .set({ done: c.done, note: c.note ?? null })
            .where(eq(woChecklistItems.id, c.id))
            .run();
        }
      }
      return tx
        .update(workOrders)
        .set({
          resolution: body.data.resolution,
          hours: body.data.hours ?? null,
          cost: body.data.cost ?? null,
          status: "completada",
          closedAt,
          signedBy: body.data.signedBy,
          signedAt: closedAt,
          signatureUrl: body.data.signatureUrl,
          signedHash,
        })
        .where(eq(workOrders.id, id))
        .returning()
        .get();
    });

    audit(req.authUser!.name, "ot_completada_firmada", "work_order", id, {
      signedBy: body.data.signedBy,
      signedAt: closedAt,
      cost: body.data.cost ?? null,
      hours: body.data.hours ?? null,
      signedHash: signedHash.slice(0, 16),
    });
    void triggerWebhooks(
      "wo.completed",
      {
        workOrderId: id,
        equipmentId: wo.equipmentId,
        type: wo.type,
        status: "completada",
        closedAt,
        operator: req.authUser!.name,
        cost: body.data.cost ?? null,
        hours: body.data.hours ?? null,
      },
      wo.centerId
    );
    return { ...row, signedHash };
  });

  // Cierre en lote: varias OTs de una misma visita con una única firma
  app.post("/api/work-orders/batch-complete", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = z
      .object({
        ids: z.array(z.number().int()).min(1).max(200),
        resolution: z.string().min(1),
        hours: z.number().nonnegative().optional(),
        cost: z.number().nonnegative().optional(),
        signedBy: z.string().min(2),
        signatureUrl: z.string().min(10),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos incompletos para el cierre en lote", details: body.error.flatten() });
    const closedAt = now();
    const okIds: number[] = [];
    const errors: Array<{ id: number; error: string }> = [];

    // Flag configurable: en lote solo se cierran OTs con checklist completo
    const requerirChecklist = getFlag("requerir_checklist_cierre", false, req.centerId);

    for (const id of body.data.ids) {
      const wo = db.select().from(workOrders).where(eq(workOrders.id, id)).get();
      if (!wo) { errors.push({ id, error: "No existe" }); continue; }
      if (req.centerId != null && wo.centerId !== req.centerId) { errors.push({ id, error: "De otro centro" }); continue; }
      if (wo.status === "completada" || wo.status === "cancelada") { errors.push({ id, error: "Ya está cerrada" }); continue; }

      if (requerirChecklist) {
        const pendientes = db.select().from(woChecklistItems).where(and(eq(woChecklistItems.workOrderId, id), eq(woChecklistItems.done, false))).all();
        if (pendientes.length > 0) {
          errors.push({ id, error: "Checklist pendiente" });
          continue;
        }
      }

      const payload = {
        workOrderId: id,
        resolution: body.data.resolution,
        hours: body.data.hours ?? null,
        cost: body.data.cost ?? null,
        signedBy: body.data.signedBy,
        signedAt: closedAt,
      };
      const signedHash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");

      db.update(workOrders)
        .set({
          resolution: body.data.resolution,
          hours: body.data.hours ?? null,
          cost: body.data.cost ?? null,
          status: "completada",
          closedAt,
          signedBy: body.data.signedBy,
          signedAt: closedAt,
          signatureUrl: body.data.signatureUrl,
          signedHash,
        })
        .where(eq(workOrders.id, id))
        .run();

      audit(req.authUser!.name, "ot_completada_firmada", "work_order", id, {
        modo: "lote",
        signedBy: body.data.signedBy,
        signedAt: closedAt,
        cost: body.data.cost ?? null,
        hours: body.data.hours ?? null,
        signedHash: signedHash.slice(0, 16),
      });
      void triggerWebhooks(
        "wo.completed",
        {
          workOrderId: id,
          equipmentId: wo.equipmentId,
          type: wo.type,
          status: "completada",
          closedAt,
          operator: req.authUser!.name,
          cost: body.data.cost ?? null,
          hours: body.data.hours ?? null,
          mode: "lote",
        },
        wo.centerId
      );
      okIds.push(id);
    }

    if (okIds.length > 0) {
      audit(req.authUser!.name, "ot_cierre_lote", "work_order", null, { ids: okIds, completadas: okIds.length, errores: errors.length });
    }
    return { ok: true, completadas: okIds, errores: errors };
  });

  // Cancelar OT (no permite pisar una OT ya firmada o cancelada)
  app.post("/api/work-orders/:id/cancel", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ reason: z.string().min(1).max(1000) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Motivo de cancelación requerido" });
    const existing = db.select().from(workOrders).where(eq(workOrders.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "OT no encontrada" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "OT no encontrada" });
    if (existing.status === "completada" || existing.status === "cancelada") {
      return reply.code(409).send({ error: "La OT ya está cerrada" });
    }
    const row = db
      .update(workOrders)
      .set({ status: "cancelada", resolution: body.data.reason, closedAt: now() })
      .where(eq(workOrders.id, id))
      .returning()
      .get();
    audit(req.authUser!.name, "ot_cancelada", "work_order", id, { reason: body.data.reason });
    return row;
  });
}