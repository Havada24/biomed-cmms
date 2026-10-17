import type { FastifyInstance } from "fastify";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { centers } from "../db/schema.ts";
import { requireAuth, requireSuperadmin } from "../auth.ts";
import { centerInputSchema } from "@biomed/shared";
import { audit } from "../lib/audit.ts";

export async function centerRoutes(app: FastifyInstance) {
  // Lista de centros: el superadmin global ve todos; el resto solo su centro.
  app.get("/api/centers", { preHandler: requireAuth }, async (req) => {
    const rows = req.isSuperadmin
      ? db.select().from(centers).orderBy(asc(centers.name)).all()
      : db.select().from(centers).where(req.centerId == null ? undefined : eq(centers.id, req.centerId)).orderBy(asc(centers.name)).all();
    return rows.map((c) => ({ id: c.id, name: c.name, code: c.code, active: Boolean(c.active), createdAt: c.createdAt }));
  });

  // Crear un centro (solo administrador global)
  app.post("/api/centers", { preHandler: requireSuperadmin }, async (req, reply) => {
    const body = centerInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos del centro inválidos" });
    const { name, code } = body.data;
    const exists = db.select({ id: centers.id }).from(centers).where(eq(centers.code, code.toLowerCase())).get();
    if (exists) return reply.code(409).send({ error: "Ya existe un centro con ese código" });
    const row = db
      .insert(centers)
      .values({ name, code: code.toLowerCase(), active: true, createdAt: now() })
      .returning()
      .get();
    audit(req.authUser!.name, "centro_creado", "center", row.id, { name, code });
    return reply.code(201).send({ id: row.id, name: row.name, code: row.code, active: true, createdAt: row.createdAt });
  });

  // Editar nombre / código / actividad de un centro (solo administrador global)
  app.patch("/api/centers/:id", { preHandler: requireSuperadmin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        name: z.string().min(2).max(120).optional(),
        code: z.string().min(2).max(40).regex(/^[a-z0-9_-]+$/).optional(),
        active: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(centers).where(eq(centers.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Centro no encontrado" });
    if (body.data.active === false && req.centerId === id) {
      return reply.code(400).send({ error: "No puedes desactivar el centro en el que estás trabajando ahora" });
    }
    if (body.data.active === false) {
      const actives = db.select({ id: centers.id }).from(centers).where(eq(centers.active, true)).all().length;
      if (actives <= 1) return reply.code(400).send({ error: "No se puede desactivar el último centro activo" });
    }
    if (body.data.code) {
      const clash = db.select({ id: centers.id }).from(centers).where(eq(centers.code, body.data.code.toLowerCase())).get();
      if (clash && clash.id !== id) return reply.code(409).send({ error: "Ya existe un centro con ese código" });
    }
    const patch: Record<string, unknown> = {};
    if (body.data.name) patch.name = body.data.name;
    if (body.data.code) patch.code = body.data.code.toLowerCase();
    if (body.data.active !== undefined) patch.active = body.data.active;
    const row = db.update(centers).set(patch).where(eq(centers.id, id)).returning().get();
    audit(req.authUser!.name, "centro_actualizado", "center", id, patch);
    return { id: row.id, name: row.name, code: row.code, active: Boolean(row.active), createdAt: row.createdAt };
  });

  // Borrar un centro (solo administrador global).
  // Solo se borra si está vacío: los datos clínicos/históricos no se destruyen
  // (un centro con usuarios, equipos u OTs se desactiva en su lugar).
  app.delete("/api/centers/:id", { preHandler: requireSuperadmin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(centers).where(eq(centers.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Centro no encontrado" });
    if (req.centerId === id) {
      return reply.code(400).send({ error: "No puedes borrar el centro en el que estás trabajando: cambia a otro centro primero." });
    }
    const total = db.select({ id: centers.id }).from(centers).all().length;
    if (total <= 1) return reply.code(400).send({ error: "No se puede borrar el único centro del sistema." });

    const usage = centerUsage(id);
    if (usage.length > 0) {
      const resumen = usage.map((u) => `${u.rows} ${CENTER_TABLE_LABELS[u.table] ?? u.table}`).join(", ");
      return reply.code(409).send({
        error: `El centro tiene datos (${resumen}). No se puede borrar: desactívalo para conservar el histórico.`,
        usage,
      });
    }

    db.delete(centers).where(eq(centers.id, id)).run();
    audit(req.authUser!.name, "centro_borrado", "center", id, { name: existing.name, code: existing.code });
    return { ok: true };
  });
}

/** Etiquetas legibles de las tablas con columna `center_id` (mensajes de 409). */
const CENTER_TABLE_LABELS: Record<string, string> = {
  users: "usuarios",
  equipment: "equipos",
  work_orders: "OTs",
  service_requests: "avisos",
  parts: "repuestos",
  part_usages: "consumos",
  contracts: "contratos",
  purchase_orders: "pedidos de compra",
  suppliers: "proveedores",
  certificates: "certificados",
  non_conformities: "no conformidades",
  notifications: "notificaciones",
  attachments: "adjuntos",
  audit_log: "registros de auditoría",
  app_settings: "ajustes",
  api_keys: "claves API",
  webhook_subscriptions: "webhooks",
  share_links: "enlaces compartidos",
  push_subscriptions: "suscripciones push",
  pm_schedules: "preventivos",
  test_results: "ensayos",
  test_templates: "plantillas",
  calibration_instruments: "instrumentos",
  calibration_events: "calibraciones",
  wo_checklist_items: "checklists",
};

/** Tablas que no impiden el borrado: configuración derivada y avisos in-app. */
const CENTER_TABLES_IGNORABLES = new Set(["app_settings", "notifications"]);

/**
 * Recuento de lo que cuelga de un centro. Se detectan las tablas con columna
 * `center_id` consultando el catálogo de SQLite, así una tabla nueva no se
 * queda fuera del control de borrado.
 */
function centerUsage(centerId: number): Array<{ table: string; rows: number }> {
  const tables = db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
  );
  const out: Array<{ table: string; rows: number }> = [];
  for (const { name } of tables) {
    if (CENTER_TABLES_IGNORABLES.has(name)) continue;
    const cols = db.all<{ name: string }>(sql`PRAGMA table_info(${sql.identifier(name)})`);
    if (!cols.some((c) => c.name === "center_id")) continue;
    const row = db.get<{ rows: number }>(
      sql`SELECT COUNT(*) AS rows FROM ${sql.identifier(name)} WHERE center_id = ${centerId}`
    );
    if ((row?.rows ?? 0) > 0) out.push({ table: name, rows: row!.rows });
  }
  return out;
}