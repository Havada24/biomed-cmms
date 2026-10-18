import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { equipment, parts, partUsages, workOrders } from "../db/schema.ts";
import { partInputSchema, partUsageSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { notifyInApp } from "../lib/notify.ts";
import { triggerWebhooks } from "../lib/webhooks.ts";

const SORTABLE = {
  name: parts.name,
  category: parts.category,
  stock: parts.stock,
  minStock: parts.minStock,
  unitCost: parts.unitCost,
  location: parts.location,
} as const;

export async function partRoutes(app: FastifyInstance) {
  // Listado de repuestos con stock y alerta de mínimo. Paginación server-side
  // cuando se pasa `page` (responde también `lowTotal`, el total de bajo stock
  // para la insignia de la cabecera); sin `page` devuelve el array completo.
  app.get("/api/parts", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z.object({
      low: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(500).default(50),
      sort: z.enum(Object.keys(SORTABLE) as [string, ...string[]]).optional(),
      dir: z.enum(["asc", "desc"]).default("asc"),
    }).parse(req.query);

    const base = req.centerId == null
      ? db.select().from(parts).all()
      : db.select().from(parts).where(eq(parts.centerId, req.centerId)).all();
    const mapped = base.map((r) => ({ ...r, lowStock: r.stock <= r.minStock }));
    const filtered = mapped.filter((r) => !q.low || r.lowStock);
    const lowTotal = mapped.filter((r) => r.lowStock).length;

    // Sin `page`: forma legacy, array completo ordenado por margen de stock
    if (q.page == null) {
      return filtered.sort((a, b) => (a.stock - a.minStock) - (b.stock - b.minStock));
    }

    const sorted = q.sort
      ? filtered.slice().sort((a, b) => {
          const col = q.sort!;
          const av = a[col as keyof typeof a];
          const bv = b[col as keyof typeof b];
          const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), "es");
          return q.dir === "desc" ? -cmp : cmp;
        })
      : filtered.sort((a, b) => (a.stock - a.minStock) - (b.stock - b.minStock));

    const total = filtered.length;
    const items = sorted.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    return { items, total, page: q.page, pageSize: q.pageSize, lowTotal };
  });

  app.post("/api/parts", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = partInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db.insert(parts).values({ ...body.data, centerId: req.centerId!, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "repuesto_creado", "part", row.id, { name: row.name, stock: row.stock });
    return reply.code(201).send(row);
  });

  app.put("/api/parts/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = partInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Repuesto no encontrado" });
    const row = db.update(parts).set(body.data).where(eq(parts.id, id)).returning().get();
    audit(req.authUser!.name, "repuesto_editado", "part", id, { name: row.name, stock: row.stock });
    return row;
  });

  // Registrar consumo de repuestos (vinculable a OT/equipo)
  app.post("/api/parts/:id/usage", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        qty: z.number().int().positive(),
        workOrderId: z.number().int().nullable().optional(),
        equipmentId: z.number().int().nullable().optional(),
        note: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (body.data.qty > part.stock) {
      return reply.code(409).send({ error: `Stock insuficiente: hay ${part.stock} ${part.unit} disponible(s)` });
    }

    // Consumo atómico: la entrada de uso y la salida de stock se confirman
    // juntas, y la comprobación de disponibilidad se revalida dentro de la
    // transacción para no dejar stock negativo en caso de escrituras concurrentes.
    let row: typeof partUsages.$inferSelect;
    let remaining: number;
    try {
      const out = db.transaction((tx) => {
        const cur = tx.select({ stock: parts.stock }).from(parts).where(eq(parts.id, id)).get();
        if (!cur || body.data.qty > cur.stock) throw new Error(`STOCK_INSUFICIENTE:${cur?.stock ?? 0}`);
        const usage = tx
          .insert(partUsages)
          .values({
            partId: id,
            workOrderId: body.data.workOrderId ?? null,
            equipmentId: body.data.equipmentId ?? null,
            qty: body.data.qty,
            operator: req.authUser!.name,
            note: body.data.note ?? null,
            usedAt: now(),
          })
          .returning()
          .get();
        const next = cur.stock - body.data.qty;
        tx.update(parts).set({ stock: next }).where(eq(parts.id, id)).run();
        return { usage, next };
      });
      row = out.usage;
      remaining = out.next;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("STOCK_INSUFICIENTE:")) {
        const available = Number(err.message.split(":")[1] ?? 0);
        return reply.code(409).send({ error: `Stock insuficiente: hay ${available} ${part.unit} disponible(s)` });
      }
      throw err;
    }
    audit(req.authUser!.name, "repuesto_consumido", "part", id, { qty: body.data.qty, workOrderId: body.data.workOrderId, remaining });

    // Alerta in-app inmediata si el stock queda bajo el mínimo
    if (remaining < part.minStock) {
      notifyInApp("repuesto_bajo_minimo", `Repuesto bajo mínimo: ${part.name}`, `Stock: ${remaining} ${part.unit} · mínimo ${part.minStock} ${part.unit}`, ["tecnico", "admin"], part.centerId);
      void triggerWebhooks("parts.low_stock", {
        partId: id,
        name: part.name,
        stock: remaining,
        unit: part.unit,
        minStock: part.minStock,
        workOrderId: body.data.workOrderId ?? null,
      }, part.centerId);
    }

    return reply.code(201).send({ usage: row, remaining, partName: part.name });
  });

  // Entrada de stock (reposición)
  app.post("/api/parts/:id/restock", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ qty: z.number().int().positive() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Cantidad inválida" });
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(404).send({ error: "Repuesto no encontrado" });
    const row = db.update(parts).set({ stock: part.stock + body.data.qty }).where(eq(parts.id, id)).returning().get();
    audit(req.authUser!.name, "repuesto_reponido", "part", id, { qty: body.data.qty, stock: row.stock });
    return row;
  });

  app.delete("/api/parts/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(404).send({ error: "Repuesto no encontrado" });
    db.delete(partUsages).where(eq(partUsages.partId, id)).run();
    db.delete(parts).where(eq(parts.id, id)).run();
    audit(req.authUser!.name, "repuesto_eliminado", "part", id);
    return { ok: true };
  });

  // Historial de consumos con nombre de repuesto
  app.get("/api/parts/:id/usages", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const part = db.select().from(parts).where(eq(parts.id, id)).get();
    if (!part) return reply.code(404).send({ error: "Repuesto no encontrado" });
    if (req.centerId != null && part.centerId !== req.centerId) return reply.code(404).send({ error: "Repuesto no encontrado" });
    const rows = db
      .select({
        id: partUsages.id,
        partId: partUsages.partId,
        partName: parts.name,
        workOrderId: partUsages.workOrderId,
        equipmentId: partUsages.equipmentId,
        qty: partUsages.qty,
        operator: partUsages.operator,
        note: partUsages.note,
        usedAt: partUsages.usedAt,
      })
      .from(partUsages)
      .innerJoin(parts, eq(partUsages.partId, parts.id))
      .where(eq(partUsages.partId, id))
      .all();
    return rows.sort((a, b) => b.usedAt.localeCompare(a.usedAt));
  });
}