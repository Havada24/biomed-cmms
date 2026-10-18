import type { FastifyInstance } from "fastify";
import { and, desc, eq, like, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { parts, purchaseOrders, suppliers } from "../db/schema.ts";
import { purchaseOrderInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { triggerWebhooks } from "../lib/webhooks.ts";

/**
 * Órdenes de compra de repuestos (ERP): numeración OC-<año>-<NNN> por centro,
 * proveedor opcional del maestro de proveedores y recepción total o parcial.
 * Al recibir se incrementa el stock automáticamente y queda auditado
 * (ISO 9001 · trazabilidad). La recepción completa emite el webhook
 * `po.received` para sistemas externos.
 */

/** Siguiente número de OC para un centro: max + 1 (evita colisiones con backfills).
 *  Se resuelve en SQL con ORDER BY + LIMIT 1 usando el índice de (center_id, po_number)
 *  en lugar de cargar todas las OC del centro en memoria. */
function nextPoNumber(centerId: number): string {
  const year = new Date().getFullYear();
  const prefix = `OC-${year}-`;
  const top = db
    .select({ poNumber: purchaseOrders.poNumber })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.centerId, centerId), like(purchaseOrders.poNumber, `${prefix}%`)))
    .orderBy(desc(purchaseOrders.poNumber))
    .limit(1)
    .get();
  let max = 0;
  if (top) {
    const n = Number(top.poNumber.slice(prefix.length));
    if (Number.isFinite(n)) max = n;
  }
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

/** Valida (si viene) que el proveedor exista y pertenezca al centro efectivo. */
function validateSupplier(supplierId: number | null | undefined, centerId: number): number | null {
  if (supplierId == null) return null;
  const s = db.select({ id: suppliers.id, centerId: suppliers.centerId }).from(suppliers).where(eq(suppliers.id, supplierId)).get();
  if (!s || s.centerId !== centerId) return -1;
  return s.id;
}

export async function purchaseOrderRoutes(app: FastifyInstance) {
  app.get("/api/purchase-orders", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({
        state: z.enum(["pedido", "recibido_parcial", "recibido", "cancelado"]).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(25),
      })
      .parse(req.query);

    const conds: ReturnType<typeof scopeByCenter>[] = [];
    if (q.state) conds.push(eq(purchaseOrders.state, q.state));
    conds.push(scopeByCenter(purchaseOrders.centerId, req));
    const scope = conds.length ? and(...conds) : undefined;

    const base = db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        partId: purchaseOrders.partId,
        partName: parts.name,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.name,
        qty: purchaseOrders.qty,
        receivedQty: purchaseOrders.receivedQty,
        unitPrice: purchaseOrders.unitPrice,
        state: purchaseOrders.state,
        costCenter: purchaseOrders.costCenter,
        expectedDate: purchaseOrders.expectedDate,
        requestedBy: purchaseOrders.requestedBy,
        notes: purchaseOrders.notes,
        createdAt: purchaseOrders.createdAt,
        receivedAt: purchaseOrders.receivedAt,
        centerId: purchaseOrders.centerId,
      })
      .from(purchaseOrders)
      .innerJoin(parts, eq(purchaseOrders.partId, parts.id))
      .leftJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
      .where(scope);

    const countBase = db
      .select({ n: sql<number>`count(*)` })
      .from(purchaseOrders)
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

    const supplierId = validateSupplier(body.data.supplierId, req.centerId!);
    if (supplierId === -1) return reply.code(400).send({ error: "El proveedor no pertenece a este centro" });

    const row = db
      .insert(purchaseOrders)
      .values({
        partId: body.data.partId,
        poNumber: nextPoNumber(req.centerId!),
        supplierId,
        qty: body.data.qty,
        receivedQty: 0,
        unitPrice: body.data.unitPrice ?? part.unitCost ?? null,
        state: "pedido",
        costCenter: body.data.costCenter ?? null,
        expectedDate: body.data.expectedDate ?? null,
        requestedBy: req.authUser!.name,
        notes: body.data.notes ?? null,
        createdAt: now(),
        receivedAt: null,
        centerId: req.centerId!,
      })
      .returning()
      .get();

    audit(req.authUser!.name, "pedido_creado", "part", body.data.partId, {
      orderId: row.id,
      poNumber: row.poNumber,
      qty: row.qty,
      supplierId: row.supplierId,
    });
    return reply.code(201).send(row);
  });

  // Recibir pedido (total o parcial): sube el stock y avanza el estado.
  app.post("/api/purchase-orders/:id/receive", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ qty: z.coerce.number().int().min(1).optional() }).safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "Cantidad inválida" });

    const po = db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).get();
    if (!po) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (req.centerId != null && po.centerId !== req.centerId) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (po.state === "recibido" || po.state === "cancelado") {
      return reply.code(409).send({ error: "El pedido ya no está pendiente de recepción" });
    }

    const pending = po.qty - po.receivedQty;
    if (pending < 1) return reply.code(409).send({ error: "Sin cantidades pendientes por recibir" });
    const qty = body.data.qty != null ? Math.min(body.data.qty, pending) : pending;

    const newReceived = po.receivedQty + qty;
    const finished = newReceived >= po.qty;
    const receivedAt = finished ? now() : po.receivedAt ?? null;

    // Recepción atómica: el pedido y el stock del repuesto se actualizan juntos
    // (si una de las dos escrituras falla, no puede quedarse el stock desfasado).
    const stockFinal = db.transaction((tx) => {
      tx.update(purchaseOrders)
        .set({ receivedQty: newReceived, state: finished ? "recibido" : "recibido_parcial", receivedAt })
        .where(eq(purchaseOrders.id, id))
        .run();
      const cur = tx.select({ stock: parts.stock }).from(parts).where(eq(parts.id, po.partId)).get()?.stock ?? 0;
      const next = cur + qty;
      tx.update(parts).set({ stock: next }).where(eq(parts.id, po.partId)).run();
      return next;
    });

    audit(req.authUser!.name, "pedido_recibido", "part", po.partId, {
      orderId: id,
      poNumber: po.poNumber,
      qty,
      receivedQty: newReceived,
      stockFinal,
    });

    if (finished) {
      await triggerWebhooks(
        "po.received",
        {
          poId: id,
          poNumber: po.poNumber,
          partId: po.partId,
          qty: po.qty,
          unitPrice: po.unitPrice,
          supplierId: po.supplierId,
          receivedAt,
          centerId: po.centerId,
        },
        po.centerId
      );
    }
    return { ok: true, receivedQty: newReceived, state: finished ? "recibido" : "recibido_parcial", stockFinal };
  });

  app.post("/api/purchase-orders/:id/cancel", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const po = db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).get();
    if (!po) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (req.centerId != null && po.centerId !== req.centerId) return reply.code(404).send({ error: "Pedido no encontrado" });
    if (po.state !== "pedido" && po.state !== "recibido_parcial") {
      return reply.code(409).send({ error: "El pedido ya no está pendiente" });
    }
    db.update(purchaseOrders).set({ state: "cancelado" }).where(eq(purchaseOrders.id, id)).run();
    audit(req.authUser!.name, "pedido_cancelado", "part", po.partId, { orderId: id, poNumber: po.poNumber });
    return { ok: true };
  });
}