import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { auditLog } from "../db/schema.ts";
import { requireRole } from "../auth.ts";

export async function auditRoutes(app: FastifyInstance) {
  // Log de auditoría (solo admin), filtrable por entidad
  app.get("/api/audit", { preHandler: requireRole("admin") }, async (req) => {
    const q = z
      .object({
        entityType: z.string().optional(),
        entityId: z.coerce.number().int().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
      })
      .parse(req.query);

    let base = db.select().from(auditLog);
    const conds = [];
    if (q.entityType) conds.push(eq(auditLog.entityType, q.entityType));
    if (q.entityId) conds.push(eq(auditLog.entityId, q.entityId));
    const rows = conds.length ? base.where(and(...conds)).all() : base.all();

    return rows
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, q.limit);
  });
}