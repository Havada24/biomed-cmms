import type { FastifyInstance } from "fastify";
import type { FastifyReply } from "fastify";
import { and, asc, count, desc, eq, like, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { equipment, partUsages, parts, workOrders } from "../db/schema.ts";
import { requireApiKey } from "../lib/apikeys.ts";

const equipmentPublic = {
  id: equipment.id,
  name: equipment.name,
  brand: equipment.brand,
  model: equipment.model,
  serial: equipment.serial,
  inventoryNo: equipment.inventoryNo,
  category: equipment.category,
  riskClass: equipment.riskClass,
  status: equipment.status,
  department: equipment.department,
  location: equipment.location,
};

const workOrdersPublic = {
  id: workOrders.id,
  equipmentId: workOrders.equipmentId,
  type: workOrders.type,
  status: workOrders.status,
  priority: workOrders.priority,
  assignedTo: workOrders.assignedTo,
  openedBy: workOrders.openedBy,
  createdAt: workOrders.createdAt,
  closedAt: workOrders.closedAt,
};

/**
 * API pública de solo lectura para integraciones (BIE / HIS / BI).
 * Autenticación: `Authorization: Bearer bcm_…` (ver /api/admin/api-keys).
 * Rate limit propio (120/min por IP) además del límite global del servidor.
 */
export async function publicApiRoutes(app: FastifyInstance) {
  const opts = {
    preHandler: requireApiKey,
    config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
  };

  app.get("/api/public/v1/equipment", opts, async (req) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
        search: z.string().optional(),
        category: z.string().optional(),
        status: z.string().optional(),
      })
      .parse(req.query);
    const conds = [eq(equipment.centerId, req.apiKey!.centerId)];
    if (q.search) conds.push(or(like(equipment.name, `%${q.search}%`), like(equipment.serial, `%${q.search}%`))!);
    if (q.category) conds.push(eq(equipment.category, q.category));
    if (q.status) conds.push(eq(equipment.status, q.status as never));
    const items = db
      .select(equipmentPublic)
      .from(equipment)
      .where(and(...conds))
      .orderBy(asc(equipment.department), asc(equipment.name))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();
    const total = db
      .select({ n: count() })
      .from(equipment)
      .where(and(...conds))
      .get()?.n ?? 0;
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.get("/api/public/v1/equipment/:id", opts, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db
      .select(equipmentPublic)
      .from(equipment)
      .where(and(eq(equipment.id, id), eq(equipment.centerId, req.apiKey!.centerId)))
      .get();
    if (!row) return reply.code(404).send({ error: "Equipo no encontrado" });
    return row;
  });

  app.get("/api/public/v1/work-orders", opts, async (req) => {
    const q = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        status: z.string().optional(),
      })
      .parse(req.query);
    const conds = [eq(workOrders.centerId, req.apiKey!.centerId)];
    if (q.status) conds.push(eq(workOrders.status, q.status as never));
    const items = db
      .select(workOrdersPublic)
      .from(workOrders)
      .where(conds.length ? conds[0] : undefined)
      .orderBy(desc(workOrders.createdAt))
      .limit(q.limit)
      .all();
    return { items };
  });

  // ── Exportación contable para ERP ───────────────────────────────────────
  // Volcados completos (sin paginación) en JSON o CSV para integración
  // con el ERP/HIS (contabilidad, costes de OT, consumos de almacén).

  app.get("/api/public/v1/export/equipment", opts, async (req, reply) => {
    const rows = db
      .select({
        id: equipment.id,
        name: equipment.name,
        brand: equipment.brand,
        model: equipment.model,
        serial: equipment.serial,
        inventory_no: equipment.inventoryNo,
        category: equipment.category,
        risk_class: equipment.riskClass,
        status: equipment.status,
        department: equipment.department,
        location: equipment.location,
        purchase_date: equipment.purchaseDate,
        warranty_until: equipment.warrantyUntil,
      })
      .from(equipment)
      .where(eq(equipment.centerId, req.apiKey!.centerId))
      .orderBy(asc(equipment.department), asc(equipment.name))
      .all();
    return replyExport(reply, rows, exportFormat(req.query as Record<string, unknown>));
  });

  app.get("/api/public/v1/export/work-orders", opts, async (req, reply) => {
    const rows = db
      .select({
        id: workOrders.id,
        equipment_id: workOrders.equipmentId,
        type: workOrders.type,
        status: workOrders.status,
        priority: workOrders.priority,
        assigned_to: workOrders.assignedTo,
        opened_by: workOrders.openedBy,
        opened_at: workOrders.createdAt,
        closed_at: workOrders.closedAt,
        description: workOrders.description,
        resolution: workOrders.resolution,
        hours: workOrders.hours,
        cost: workOrders.cost,
        source: workOrders.source,
      })
      .from(workOrders)
      .where(and(eq(workOrders.centerId, req.apiKey!.centerId), eq(workOrders.status, "completada")))
      .orderBy(desc(workOrders.closedAt))
      .all();
    return replyExport(reply, rows, exportFormat(req.query as Record<string, unknown>));
  });

  app.get("/api/public/v1/export/consumptions", opts, async (req, reply) => {
    const rows = db
      .select({
        id: partUsages.id,
        part_id: partUsages.partId,
        part_name: parts.name,
        part_number: parts.partNumber,
        qty: partUsages.qty,
        operator: partUsages.operator,
        note: partUsages.note,
        used_at: partUsages.usedAt,
      })
      .from(partUsages)
      .innerJoin(parts, eq(partUsages.partId, parts.id))
      .where(eq(parts.centerId, req.apiKey!.centerId))
      .orderBy(desc(partUsages.usedAt))
      .all();
    return replyExport(reply, rows, exportFormat(req.query as Record<string, unknown>));
  });
}

/**
 * Serializa el volcado según `?format=csv|json`; por defecto CSV (una fila por
 * línea, comas escapadas). Pensado para ingestión directa en el ERP contable.
 */
function replyExport(reply: FastifyReply, rows: Array<Record<string, unknown>>, format?: string) {
  if (format === "json") return reply.send(rows);
  reply.header("Content-Type", "text/csv; charset=utf-8");
  reply.header("Content-Disposition", "attachment");
  return reply.send(toCsv(rows));
}

/** Lee `?format=` (csv|json, por defecto csv) del query de la petición. */
function exportFormat(query: Record<string, unknown> | undefined): string {
  const q = z.object({ format: z.enum(["csv", "json"]).optional() }).safeParse(query ?? {});
  return q.success && q.data.format ? q.data.format : "csv";
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return "";
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const headers = Object.keys(rows[0]);
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
}