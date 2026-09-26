import type { FastifyInstance } from "fastify";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { parts, purchaseOrders } from "../db/schema.ts";
import { purchaseOrderInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/**
 * Pedidos de compra de repuestos: cuando el stock está bajo el mínimo se
 * genera una orden de compra; al "recibir" el pedido se incrementa el stock
 * automáticamente y quedan auditados (ISO 9001 · requisito de trazabilidad).
 */
export async function purchaseOrderRoutes(app: FastifyInstance) {
  app.get("/api/purchase-orders", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({
        state: z.enum(["pedido", "recibido", "cancelado"]).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(25),
      })
      .parse(req.query);

    const conds = [];
    if (q.state) conds.push(eq(purchaseOrders.state, q.state));
    conds.push(scopeByCenter(parts.centerId, req));
    const scope = conds.length ? and(...conds) : undefined;

    const base = db
      .select({
        id: purchaseOrders.id,
        partId: purchaseOrders.partId,
        partName: parts.name,
        qty: purchaseOrders.qty,
        unitPrice: purchaseOrders.unitPrice,
        state: purchaseOrders.state,
        requestedBy: purchaseOrders.requestedBy,
        notes: purchaseOrders.notes,
        createdAt: purchaseOrders.createdAt,
        receivedAt: purchaseOrders.receivedAt,
      })
      .from(purchaseOrders)
      .innerJoin(parts, eq(purchaseOrders.partId, parts.id))
      .where(scope);

    const countBase = db
      .select({ n: sql<number>`count(*)` })
      .from(purchaseOrders)
      .innerJoin(parts, eq(purchaseOrders.partId, parts.id))
      .where(scope);
    const total = countBase.get()?.n ?? 0;
    const items = base
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.post("/api/purchase-orders", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = purchaseOrderInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const part = db.select().from(parts).where(eq(parts.id, body.data.partId)).get();
    if (!part) return reply.code(400).send({ error: "Repuesto inexistente" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(400).send({ error: "El repuesto no pertenece a este centro" });

    const row = db
      .insert(purchaseOrders)
      .values({
        partId: body.data.partId,
        qty: body.data.qty,
        unitPrice: body.data.unitPrice ?? part.unitCost ?? null,
        state: "pedido",
        requestedBy: req.authUser!.name,
        notes: body.data.notes ?? null,
        createdAt: now(),
        receivedAt: null,
      })
      .returning()
      .get();

    audit(req.authUser!.name, "pedido_creado", "part", body.data.partId, { orderId: row.id, qty: body.data.qty });
    return reply.code(201).send(row);
  });

  // Recibir pedido: sube el stock del repuesto y marca el pedido como recibido
  app.post("/api/purchase-orders/:id/receive", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const po = db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).get();
    if (!po) return reply.code(404).send({ error: "Pedido no encontrado" });
    const part = db.select().from(parts).where(eq(parts.id, po.partId)).get();
    if (!part) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (po.state !== "pedido") return reply.code(409).send({ error: "El pedido ya no está en estado pendiente" });

    const receivedAt = now();
    db.update(purchaseOrders)
      .set({ state: "recibido", receivedAt })
      .where(eq(purchaseOrders.id, id))
      .run();
    const cur = db.select({ stock: parts.stock }).from(parts).where(eq(parts.id, po.partId)).get()?.stock ?? 0;
    const stockFinal = cur + po.qty;
    db.update(parts).set({ stock: stockFinal }).where(eq(parts.id, po.partId)).run();

    audit(req.authUser!.name, "pedido_recibido", "part", po.partId, { orderId: id, qty: po.qty, stockFinal });
    return { ok: true, receivedAt };
  });

  app.post("/api/purchase-orders/:id/cancel", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const po = db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).get();
    if (!po) return reply.code(404).send({ error: "Pedido no encontrado" });
    const part = db.select().from(parts).where(eq(parts.id, po.partId)).get();
    if (!part) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (po.state !== "pedido") return reply.code(409).send({ error: "El pedido ya no está en estado pendiente" });
    db.update(purchaseOrders).set({ state: "cancelado" }).where(eq(purchaseOrders.id, id)).run();
    audit(req.authUser!.name, "pedido_cancelado", "part", po.partId, { orderId: id });
    return { ok: true };
  });
}