import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { equipment, serviceRequests, workOrders } from "../db/schema.ts";
import { serviceRequestInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { notifyRecipients } from "../lib/mailer.ts";
import { sendPushToRoles } from "../lib/push.ts";
import { triggerWebhooks } from "../lib/webhooks.ts";
import { audit } from "../lib/audit.ts";

export async function requestRoutes(app: FastifyInstance) {
  // Listado de avisos (todas las roles autenticados)
  app.get("/api/requests", { preHandler: requireRole("admin", "tecnico", "enfermeria") }, async (req) => {
    const conds = [scopeByCenter(serviceRequests.centerId, req)!];
    const rows = db.select({
      id: serviceRequests.id,
      equipmentId: serviceRequests.equipmentId,
      equipmentName: equipment.name,
      reportedBy: serviceRequests.reportedBy,
      description: serviceRequests.description,
      status: serviceRequests.status,
      workOrderId: serviceRequests.workOrderId,
      createdAt: serviceRequests.createdAt,
    }).from(serviceRequests).innerJoin(equipment, eq(serviceRequests.equipmentId, equipment.id)).where(and(...conds)).all();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  // Crear aviso (cualquier usuario autenticado). reportedBy SIEMPRE del actor
  // autenticado (no se confía en el cliente): evita suplantación en el listado.
  app.post("/api/requests", { preHandler: requireRole("admin", "tecnico", "enfermeria") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = serviceRequestInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const eqRow = db.select().from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
    if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
    if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(400).send({ error: "El equipo no pertenece a este centro" });
    const row = db.insert(serviceRequests).values({ ...body.data, reportedBy: req.authUser!.name, status: "abierto", centerId: req.centerId!, createdAt: now() }).returning().get();
    await notifyRecipients(
      "aviso",
      `Nuevo aviso de avería: ${eqRow.name}`,
      `Equipo: ${eqRow.name} (${eqRow.brand} ${eqRow.model} · ${eqRow.department})\n\n${row.description}\n\nNotificado por: ${row.reportedBy}`,
      ["tecnico", "admin"],
      req.centerId
    );
    void sendPushToRoles(["tecnico", "admin"], {
      title: "Nuevo aviso de avería",
      body: `${eqRow.name} (${eqRow.department})\n${row.description}`,
      url: "/avisos",
    }, req.centerId);
    audit(req.authUser!.name, "aviso_creado", "request", row.id, { equipmentId: row.equipmentId });
    void triggerWebhooks(
      "aviso.created",
      {
        requestId: row.id,
        equipmentId: row.equipmentId,
        status: row.status,
        reportedBy: row.reportedBy,
        description: row.description,
      },
      req.centerId
    );
    return reply.code(201).send(row);
  });

  // Público: aviso desde el QR (sin autenticación)
  app.post(
    "/api/public/aviso",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = serviceRequestInputSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
      // Respuesta uniforme (siempre 201, sin id): evita el oráculo de inventario
      // (antes 201 vs 404 delataba qué equipos existen).
      const eqRow = db.select().from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
      if (eqRow) {
        // Sin suplantación: lo notificado es siempre una persona externa a la sesión
        const reportedBy = `Público — ${body.data.reportedBy.slice(0, 60)}`;
        const row = db
          .insert(serviceRequests)
          .values({ ...body.data, reportedBy, status: "abierto", centerId: eqRow.centerId, createdAt: now() })
          .returning()
          .get();
        await notifyRecipients(
          "aviso",
          `Nuevo aviso de avería (QR): ${eqRow.name}`,
          `Equipo: ${eqRow.name} (${eqRow.brand} ${eqRow.model} · ${eqRow.department})\n\n${row.description}\n\nNotificado por: ${row.reportedBy}`,
          ["tecnico", "admin"],
          eqRow.centerId
        );
        void sendPushToRoles(["tecnico", "admin"], {
          title: "Nuevo aviso de avería (QR)",
          body: `${eqRow.name} (${eqRow.department})\n${row.description}`,
          url: "/avisos",
        }, eqRow.centerId);
        audit("Sistema", "aviso_publico", "request", row.id, { equipmentId: row.equipmentId, ip: req.ip });
        void triggerWebhooks(
          "aviso.created",
          {
            requestId: row.id,
            equipmentId: row.equipmentId,
            status: row.status,
            reportedBy: row.reportedBy,
            description: row.description,
            source: "qr_publico",
          },
          eqRow.centerId
        );
      }
      return reply.code(201).send({ ok: true, message: "Aviso registrado" });
    }
  );

  // Convertir aviso en OT correctiva
  app.post("/api/requests/:id/convert", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const sr = db.select().from(serviceRequests).where(eq(serviceRequests.id, id)).get();
    if (!sr) return reply.code(404).send({ error: "Aviso no encontrado" });
    if (req.centerId != null && sr.centerId !== req.centerId) return reply.code(404).send({ error: "Aviso no encontrado" });
    if (sr.workOrderId) return reply.code(409).send({ error: "El aviso ya tiene OT" });

    const wo = db.insert(workOrders).values({
      equipmentId: sr.equipmentId,
      type: "correctiva",
      status: "pendiente",
      priority: "alta",
      assignedTo: null,
      openedBy: `Aviso de ${sr.reportedBy}`,
      description: sr.description,
      resolution: null,
      cost: null,
      hours: null,
      source: "aviso",
      centerId: sr.centerId,
      createdAt: now(),
      closedAt: null,
    }).returning().get();

    db.update(serviceRequests).set({ status: "convertido", workOrderId: wo.id }).where(eq(serviceRequests.id, id)).run();
    audit(req.authUser!.name, "aviso_convertido", "request", id, { workOrderId: wo.id });
    return { request: { ...sr, status: "convertido", workOrderId: wo.id }, workOrder: wo };
  });

  app.post("/api/requests/:id/close", { preHandler: requireRole("admin", "tecnico", "enfermeria") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const sr = db.select().from(serviceRequests).where(eq(serviceRequests.id, id)).get();
    if (!sr) return reply.code(404).send({ error: "Aviso no encontrado" });
    if (req.centerId != null && sr.centerId !== req.centerId) return reply.code(404).send({ error: "Aviso no encontrado" });
    db.update(serviceRequests).set({ status: "cerrado" }).where(eq(serviceRequests.id, id)).run();
    audit(req.authUser!.name, "aviso_cerrado", "request", id);
    return { ok: true };
  });
}