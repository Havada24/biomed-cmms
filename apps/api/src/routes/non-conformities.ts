import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { nonConformities } from "../db/schema.ts";
import { NC_SOURCES, NC_STATES, ncCloseSchema, ncInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { triggerWebhooks } from "../lib/webhooks.ts";

/** Código secuencial por año y centro: NC-2026-001 (cada centro su serie). */
export function nextCode(centerId?: number | null): string {
  const year = new Date().getFullYear();
  const prefix = `NC-${year}-`;
  const all = db.select({ code: nonConformities.code, centerId: nonConformities.centerId }).from(nonConformities).all();
  const count = all.filter((n) => n.code.startsWith(prefix) && (centerId == null || n.centerId === centerId)).length;
  return `${prefix}${String(count + 1).padStart(3, "0")}`;
}

export async function nonConformityRoutes(app: FastifyInstance) {
  // Listado paginado con filtros
  app.get("/api/non-conformities", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({
        q: z.string().optional(),
        state: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);

    let rows = req.centerId == null
      ? db.select().from(nonConformities).all()
      : db.select().from(nonConformities).where(eq(nonConformities.centerId, req.centerId)).all();
    if (q.state) rows = rows.filter((n) => n.state === q.state);
    if (q.q) {
      const p = q.q.toLowerCase();
      rows = rows.filter(
        (n) => n.title.toLowerCase().includes(p) || n.code.toLowerCase().includes(p) || (n.description ?? "").toLowerCase().includes(p)
      );
    }
    rows.sort((a, b) => b.foundAt.localeCompare(a.foundAt));
    return {
      items: rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize),
      total: rows.length,
      page: q.page,
      pageSize: q.pageSize,
    };
  });

  // Registrar una no conformidad (queda abierta)
  app.post("/api/non-conformities", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = ncInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db
      .insert(nonConformities)
      .values({
        code: nextCode(req.centerId),
        title: body.data.title,
        description: body.data.description,
        severity: body.data.severity,
        source: body.data.source,
        equipmentId: body.data.equipmentId ?? null,
        workOrderId: body.data.workOrderId ?? null,
        state: "abierta",
        foundAt: now(),
        reportedBy: req.authUser!.name,
        cause: body.data.cause ?? null,
        action: body.data.action ?? null,
        correctiveOwner: body.data.correctiveOwner ?? null,
        correctiveDue: body.data.correctiveDue ?? null,
        closedAt: null,
        closedBy: null,
        notes: body.data.notes ?? null,
        centerId: req.centerId!,
      })
      .returning()
      .get();
    audit(req.authUser!.name, "nc_creada", "non_conformity", row.id, { code: row.code, title: row.title });
    void triggerWebhooks("nc.created", {
      ncId: row.id,
      code: row.code,
      title: row.title,
      severity: row.severity,
      source: row.source,
      reportedBy: row.reportedBy,
    }, req.centerId);
    return reply.code(201).send(row);
  });

  // Editar: causa, acción correctiva, responsable, estado…
  app.patch("/api/non-conformities/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(nonConformities).where(eq(nonConformities.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "NC no encontrada" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "NC no encontrada" });

    const body = z
      .object({
        title: z.string().min(3).optional(),
        description: z.string().min(3).optional(),
        severity: z.enum(["alta", "media", "baja"]).optional(),
        source: z.enum(NC_SOURCES).optional(),
        equipmentId: z.number().int().nullable().optional(),
        workOrderId: z.number().int().nullable().optional(),
        state: z.enum(NC_STATES).optional(),
        cause: z.string().nullable().optional(),
        action: z.string().nullable().optional(),
        correctiveOwner: z.string().nullable().optional(),
        correctiveDue: z.string().nullable().optional(),
        notes: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });

    const row = db
      .update(nonConformities)
      .set({
        ...body.data,
        // Al editar una NC cerrada sin estado explícito, se reabre (queda a la espera de revisión)
        ...(existing.state === "cerrada" && body.data.state === undefined ? { closedAt: null, closedBy: null } : {}),
      })
      .where(eq(nonConformities.id, id))
      .returning()
      .get();
    audit(req.authUser!.name, "nc_actualizada", "non_conformity", id, { code: row.code, cambios: Object.keys(body.data) });
    return row;
  });

  // Cierre formal de una NC (ISO 9001 10.2): exige verificación de eficacia
  app.post("/api/non-conformities/:id/close", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(nonConformities).where(eq(nonConformities.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "NC no encontrada" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "NC no encontrada" });
    if (existing.state === "cerrada") return reply.code(409).send({ error: "La NC ya está cerrada" });

    const body = ncCloseSchema.safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "Indica si la acción correctiva ha sido eficaz" });
    if (body.data.eficacia === "no_eficaz") {
      return reply
        .code(400)
        .send({ error: "La acción no se considera eficaz: la NC permanece abierta. Revisa la causa raíz y amplía la acción correctiva." });
    }

    const row = db
      .update(nonConformities)
      .set({
        state: "cerrada",
        closedAt: now(),
        closedBy: req.authUser!.name,
        eficacia: body.data.eficacia,
        eficaciaNota: body.data.nota ?? null,
        eficaciaBy: req.authUser!.name,
        eficaciaAt: now(),
      })
      .where(eq(nonConformities.id, id))
      .returning()
      .get();
    audit(req.authUser!.name, "nc_cerrada", "non_conformity", id, { code: row.code, eficacia: body.data.eficacia });
    return row;
  });

  // Estadísticas resumidas (contadores por estado)
  app.get("/api/non-conformities/summary", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const rows = req.centerId == null
      ? db.select().from(nonConformities).all()
      : db.select().from(nonConformities).where(eq(nonConformities.centerId, req.centerId)).all();
    return {
      abiertas: rows.filter((n) => n.state === "abierta").length,
      enCurso: rows.filter((n) => n.state === "en_curso").length,
      cerradas: rows.filter((n) => n.state === "cerrada").length,
      altaPrioridad: rows.filter((n) => n.severity === "alta" && n.state !== "cerrada").length,
    };
  });
}