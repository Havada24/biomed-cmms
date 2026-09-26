import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, now } from "../db/client.ts";
import { pushSubscriptions } from "../db/schema.ts";
import { requireAuth } from "../auth.ts";
import { getVapidPublicKey } from "../lib/push.ts";

export async function pushRoutes(app: FastifyInstance) {
  // Clave pública VAPID para que el cliente (PWA) se suscriba.
  // Si el servidor no tiene VAPID configurado, devuelve key: null y la UI oculta el toggle.
  app.get("/api/push/public-key", async () => ({ key: getVapidPublicKey() }));

  const subSchema = z.object({
    endpoint: z.string().url(),
    keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
  });

  // Alta de suscripción (idempotente por endpoint).
  app.post("/api/push/subscribe", { preHandler: requireAuth }, async (req, reply) => {
    const body = subSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Suscripción inválida" });
    const { endpoint, keys } = body.data;
    db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
    db.insert(pushSubscriptions)
      .values({ userId: req.authUser!.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, createdAt: now() })
      .run();
    return reply.code(201).send({ ok: true });
  });

  // Baja de suscripción.
  app.delete("/api/push/subscribe", { preHandler: requireAuth }, async (req, reply) => {
    const body = z.object({ endpoint: z.string().min(1) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Suscripción inválida" });
    db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, body.data.endpoint)).run();
    return { ok: true };
  });
}