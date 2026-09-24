import type { FastifyInstance } from "fastify";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { auditLog } from "../db/schema.ts";
import { requireRole } from "../auth.ts";

export async function auditRoutes(app: FastifyInstance) {
  // Log de auditoría (solo admin): paginado, filtrable por entidad y texto
  app.get("/api/audit", { preHandler: requireRole("admin") }, async (req) => {
    const q = z
      .object({
        entityType: z.string().optional(),
        entityId: z.coerce.number().int().optional(),
        q: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(500).default(50),
      })
      .parse(req.query);

    let base = db.select().from(auditLog);
    const conds = [];
    if (q.entityType) conds.push(eq(auditLog.entityType, q.entityType));
    if (q.entityId) conds.push(eq(auditLog.entityId, q.entityId));
    if (q.q) {
      const p = `%${q.q.toLowerCase()}%`;
      conds.push(
        or(
          like(sql`lower(${auditLog.actor})`, p),
          like(sql`lower(${auditLog.action})`, p),
          like(sql`lower(${auditLog.details})`, p)
        )!
      );
    }

    const filtered = conds.length ? base.where(and(...conds)) : base;
    const total = filtered.all().length;
    const items = filtered
      .orderBy(desc(auditLog.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();

    return { items, total, page: q.page, pageSize: q.pageSize };
  });
}