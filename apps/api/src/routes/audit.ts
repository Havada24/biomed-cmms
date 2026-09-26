import type { FastifyInstance } from "fastify";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { auditLog } from "../db/schema.ts";
import { requireSuperadmin } from "../auth.ts";

export async function auditRoutes(app: FastifyInstance) {
  // Log de auditoría (solo superadmin global, el log es común a todos los centros)
  app.get("/api/audit", { preHandler: requireSuperadmin }, async (req) => {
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
      const p = `%${q.q.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conds.push(
        or(
          sql`lower(${auditLog.actor}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${auditLog.action}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${auditLog.details}) LIKE ${p} ESCAPE '\\'`
        )!
      );
    }

    const filtered = conds.length ? base.where(and(...conds)) : base;
    const countBase = db.select({ n: sql<number>`count(*)` }).from(auditLog);
    const total = (conds.length ? countBase.where(and(...conds)) : countBase).get()?.n ?? 0;
    const items = filtered
      .orderBy(desc(auditLog.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();

    return { items, total, page: q.page, pageSize: q.pageSize };
  });
}