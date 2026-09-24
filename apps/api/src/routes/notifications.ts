import type { FastifyInstance } from "fastify";
import { and, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { notifications } from "../db/schema.ts";
import { requireAuth } from "../auth.ts";

/** Filtro por rol del usuario: recipient = "role:<rol>" o "todos". */
function mineFilter(role: string) {
  return or(eq(notifications.recipient, `role:${role}`), eq(notifications.recipient, "todos"));
}

export async function notificationRoutes(app: FastifyInstance) {
  // Campana: mis notificaciones in-app + contador de no leídas
  app.get("/api/notifications/mine", { preHandler: requireAuth }, async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(200).default(30) }).parse(req.query);
    const rows = db
      .select()
      .from(notifications)
      .where(mineFilter(req.authUser!.role)!)
      .orderBy(desc(notifications.createdAt))
      .limit(q.limit)
      .all();
    const unread = db
      .select({ n: sql<number>`count(*)` })
      .from(notifications)
      .where(and(mineFilter(req.authUser!.role)!, eq(notifications.read, false)))
      .get();
    return { items: rows, unread: Number(unread?.n ?? 0) };
  });

  // Marcar una como leída
  app.post("/api/notifications/read/:id", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(notifications).where(and(eq(notifications.id, id), mineFilter(req.authUser!.role)!)).get();
    if (!row) return reply.code(404).send({ error: "Notificación no encontrada" });
    db.update(notifications).set({ read: true }).where(eq(notifications.id, id)).run();
    return { ok: true };
  });

  // Marcar todas las mías como leídas
  app.post("/api/notifications/read-all", { preHandler: requireAuth }, async (req) => {
    const rows = db.select({ id: notifications.id }).from(notifications).where(mineFilter(req.authUser!.role)!).all();
    for (const r of rows) db.update(notifications).set({ read: true }).where(eq(notifications.id, r.id)).run();
    return { ok: true };
  });
}