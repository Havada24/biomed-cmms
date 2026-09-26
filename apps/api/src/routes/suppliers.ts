import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { suppliers } from "../db/schema.ts";
import { supplierInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/**
 * Maestro de proveedores (ERP): proveedores por centro, reutilizables en
 * contratos y órdenes de compra. El CIF identifica legalmente al proveedor
 * (único en todo el sistema).
 */
export async function supplierRoutes(app: FastifyInstance) {
  app.get("/api/suppliers", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({
        q: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);

    const conds: ReturnType<typeof scopeByCenter>[] = [];
    if (q.q) {
      const term = `%${q.q}%`;
      conds.push(or(like(suppliers.name, term), like(suppliers.cif, term), like(suppliers.email, term))!);
    }
    conds.push(scopeByCenter(suppliers.centerId, req));
    const scope = conds.length ? and(...conds) : undefined;

    const total = db.select({ n: sql<number>`count(*)` }).from(suppliers).where(scope).get()?.n ?? 0;
    const items = db
      .select()
      .from(suppliers)
      .where(scope)
      .orderBy(desc(suppliers.active), asc(suppliers.name))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.post("/api/suppliers", { preHandler: requireRole("admin") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = supplierInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });

    const dup = db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.cif, body.data.cif)).get();
    if (dup) return reply.code(409).send({ error: "Ya existe un proveedor con ese CIF" });

    const row = db
      .insert(suppliers)
      .values({ ...body.data, active: body.data.active ?? true, centerId: req.centerId!, createdAt: now() })
      .returning()
      .get();
    audit(req.authUser!.name, "proveedor_creado", "supplier", row.id, { name: row.name, cif: row.cif });
    return reply.code(201).send(row);
  });

  app.patch("/api/suppliers/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = supplierInputSchema.partial().safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });

    const existing = db.select().from(suppliers).where(eq(suppliers.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Proveedor no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Proveedor no encontrado" });
    if (body.data.cif && body.data.cif !== existing.cif) {
      const dup = db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.cif, body.data.cif)).get();
      if (dup) return reply.code(409).send({ error: "Ya existe un proveedor con ese CIF" });
    }

    const row = db.update(suppliers).set(body.data).where(eq(suppliers.id, id)).returning().get();
    audit(req.authUser!.name, "proveedor_editado", "supplier", id, { name: row.name });
    return row;
  });

  // Baja lógica: los proveedores referenciados por contratos/OCs no se borran.
  app.delete("/api/suppliers/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(suppliers).where(eq(suppliers.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Proveedor no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Proveedor no encontrado" });
    db.update(suppliers).set({ active: false }).where(eq(suppliers.id, id)).run();
    audit(req.authUser!.name, "proveedor_desactivado", "supplier", id, { name: existing.name });
    return { ok: true };
  });
}