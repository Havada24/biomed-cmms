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
    const scope = req.centerId == null ? undefined : eq(notifications.centerId, req.centerId);
    const rows = db
      .select()
      .from(notifications)
      .where(req.centerId == null ? mineFilter(req.authUser!.role)! : and(mineFilter(req.authUser!.role)!, scope!))
      .orderBy(desc(notifications.createdAt))
      .limit(q.limit)
      .all();
    const unread = db
      .select({ n: sql<number>`count(*)` })
      .from(notifications)
      .where(req.centerId == null ? and(mineFilter(req.authUser!.role)!, eq(notifications.read, false)) : and(mineFilter(req.authUser!.role)!, eq(notifications.read, false), scope!))
      .get();
    return { items: rows, unread: Number(unread?.n ?? 0) };
  });

  // Marcar una como leída
  app.post("/api/notifications/read/:id", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db
      .select()
      .from(notifications)
      .where(req.centerId == null ? and(eq(notifications.id, id), mineFilter(req.authUser!.role)!) : and(eq(notifications.id, id), mineFilter(req.authUser!.role)!, eq(notifications.centerId, req.centerId)))
      .get();
    if (!row) return reply.code(404).send({ error: "Notificación no encontrada" });
    db.update(notifications).set({ read: true }).where(eq(notifications.id, id)).run();
    return { ok: true };
  });

  // Marcar todas las mías como leídas. Un único UPDATE: la versión anterior
  // seleccionaba todos los ids y ejecutaba un UPDATE por fila (un aviso crea
  // una notificación por destinatario, así que esta ruta crecía sin límite y
  // con miles de filas tardaba segundos bloqueando el hilo).
  app.post("/api/notifications/read-all", { preHandler: requireAuth }, async (req) => {
    const conds = [mineFilter(req.authUser!.role)!];
    if (req.centerId != null) conds.push(eq(notifications.centerId, req.centerId));
    db.update(notifications).set({ read: true }).where(and(...conds)).run();
    return { ok: true };
  });
}