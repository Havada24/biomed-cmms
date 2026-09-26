import type { FastifyInstance } from "fastify";
import { and, asc, count, desc, eq, like, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { equipment, workOrders } from "../db/schema.ts";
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
}