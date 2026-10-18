import type { FastifyInstance } from "fastify";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { contracts, equipment, suppliers } from "../db/schema.ts";
import { contractInputSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/** Valida (si viene) que el proveedor exista y sea del centro efectivo. */
function validateSupplierId(supplierId: number | null | undefined, centerId: number | null): number | null {
  if (supplierId == null) return null;
  const s = db.select({ id: suppliers.id, centerId: suppliers.centerId }).from(suppliers).where(eq(suppliers.id, supplierId)).get();
  if (!s || (centerId != null && s.centerId !== centerId)) return -1;
  return s.id;
}

export async function contractRoutes(app: FastifyInstance) {
  app.get("/api/contracts", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    // `page` opcional: sin él se mantiene el array clásico (compat);
    // con él se pagina en SQL (limit/offset + count(*)) para no cargar la tabla entera.
    const q = z
      .object({
        q: z.string().trim().max(120).optional(),
        state: z.enum(["vigente", "proximo", "vencido", "indefinido"]).optional(),
        page: z.coerce.number().int().min(1).optional(),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);

    const conds: (ReturnType<typeof scopeByCenter> | undefined)[] = [scopeByCenter(contracts.centerId, req)];
    // Filtro de estado en SQL: se deriva de endDate frente a hoy, así que se
    // traduce a rangos de fechas (los ISO compara bien como texto).
    if (q.state) {
      const today = new Date().toISOString().slice(0, 10);
      const in60 = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      if (q.state === "indefinido") conds.push(sql`${contracts.endDate} IS NULL`);
      else {
        conds.push(sql`${contracts.endDate} IS NOT NULL`);
        if (q.state === "vencido") conds.push(sql`${contracts.endDate} < ${today}`);
        if (q.state === "vigente") conds.push(sql`${contracts.endDate} >= ${in60}`);
        if (q.state === "proximo") conds.push(sql`${contracts.endDate} >= ${today} AND ${contracts.endDate} < ${in60}`);
      }
    }
    if (q.q) {
      const p = `%${q.q.toLowerCase()}%`;
      conds.push(
        sql`(lower(coalesce(${contracts.supplier},'')) LIKE ${p} ESCAPE '\\'
          OR lower(coalesce(${contracts.description},'')) LIKE ${p} ESCAPE '\\'
          OR lower(coalesce(${equipment.name},'')) LIKE ${p} ESCAPE '\\'
          OR lower(coalesce(${suppliers.name},'')) LIKE ${p} ESCAPE '\\')`
      );
    }
    const scope = and(...conds.filter(Boolean)!);

    const base = db
      .select({
        id: contracts.id,
        supplier: contracts.supplier,
        supplierId: contracts.supplierId,
        supplierName: suppliers.name,
        type: contracts.type,
        equipmentId: contracts.equipmentId,
        equipmentName: equipment.name,
        description: contracts.description,
        startDate: contracts.startDate,
        endDate: contracts.endDate,
        annualCost: contracts.annualCost,
        notes: contracts.notes,
        createdAt: contracts.createdAt,
      })
      .from(contracts)
      .leftJoin(equipment, eq(contracts.equipmentId, equipment.id))
      .leftJoin(suppliers, eq(contracts.supplierId, suppliers.id))
      .where(scope);

    const decorate = <R extends { endDate: string | null }>(rows: R[]) =>
      rows.map((r) => {
        const end = r.endDate ? new Date(r.endDate).getTime() : null;
        const today = Date.now();
        const state = end == null ? "indefinido" : end < today ? "vencido" : end - today < 60 * 24 * 3600 * 1000 ? "proximo" : "vigente";
        return { ...r, state };
      });

    // Orden determinista en SQL (endDate DESC, nulls al final) antes de paginar.
    const ordered = base.orderBy(sql`${contracts.endDate} IS NULL`, desc(contracts.endDate));

    if (q.page == null) {
      // Compatible con el front actual: array completo pero acotado y ordenado en SQL.
      return decorate(ordered.limit(500).all());
    }

    const total =
      db
        .select({ n: sql<number>`count(*)` })
        .from(contracts)
        .leftJoin(equipment, eq(contracts.equipmentId, equipment.id))
        .leftJoin(suppliers, eq(contracts.supplierId, suppliers.id))
        .where(scope)
        .get()?.n ?? 0;
    const items = decorate(ordered.limit(q.pageSize).offset((q.page - 1) * q.pageSize).all());
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.post("/api/contracts", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = contractInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    if (body.data.equipmentId != null) {
      const eqRow = db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
      if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
      if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(400).send({ error: "El equipo no pertenece a este centro" });
    }
    if (validateSupplierId(body.data.supplierId, req.centerId ?? null) === -1) {
      return reply.code(400).send({ error: "El proveedor no pertenece a este centro" });
    }
    const row = db.insert(contracts).values({ ...body.data, centerId: req.centerId!, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "contrato_creado", "contract", row.id, { supplier: row.supplier, type: row.type });
    return reply.code(201).send(row);
  });

  app.put("/api/contracts/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = contractInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(contracts).where(eq(contracts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Contrato no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Contrato no encontrado" });
    if (body.data.equipmentId != null) {
      const eqRow = db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
      if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
      if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(400).send({ error: "El equipo no pertenece a este centro" });
    }
    if (validateSupplierId(body.data.supplierId, req.centerId ?? null) === -1) {
      return reply.code(400).send({ error: "El proveedor no pertenece a este centro" });
    }
    const row = db.update(contracts).set(body.data).where(eq(contracts.id, id)).returning().get();
    audit(req.authUser!.name, "contrato_editado", "contract", id, { supplier: row.supplier });
    return row;
  });

  app.delete("/api/contracts/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(contracts).where(eq(contracts.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Contrato no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Contrato no encontrado" });
    db.delete(contracts).where(eq(contracts.id, id)).run();
    audit(req.authUser!.name, "contrato_eliminado", "contract", id);
    return { ok: true };
  });
}