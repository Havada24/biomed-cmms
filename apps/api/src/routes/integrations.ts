import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { apiKeys, webhookSubscriptions } from "../db/schema.ts";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { generateApiKey } from "../lib/apikeys.ts";
import { audit } from "../lib/audit.ts";
import { newWebhookSecret, parseEvents, sendTestWebhook, WEBHOOK_EVENTS } from "../lib/webhooks.ts";

/** Gestión de claves de API pública y suscripciones de webhook (solo admin). */
export async function integrationRoutes(app: FastifyInstance) {
  const admin = requireRole("admin");

  // ── Claves de API ────────────────────────────────────────────────────────
  app.get("/api/admin/api-keys", { preHandler: admin }, async (req) => {
    return db
      .select({ id: apiKeys.id, name: apiKeys.name, keyPrefix: apiKeys.keyPrefix, active: apiKeys.active, lastUsedAt: apiKeys.lastUsedAt, createdAt: apiKeys.createdAt })
      .from(apiKeys)
      .where(scopeByCenter(apiKeys.centerId, req))
      .orderBy(desc(apiKeys.id))
      .limit(200)
      .all();
  });

  app.post("/api/admin/api-keys", { preHandler: admin }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = z.object({ name: z.string().min(3).max(80) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Nombre requerido (mín. 3 caracteres)" });
    const secret = generateApiKey(body.data.name, req.authUser!.name, req.centerId);
    audit(req.authUser!.name, "api_key_creada", "api_key", null, { name: body.data.name });
    // El secreto solo se muestra una vez; no se puede recuperar después.
    return reply.code(201).send({ secret });
  });

  app.patch("/api/admin/api-keys/:id", { preHandler: admin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ active: z.boolean() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(apiKeys).where(eq(apiKeys.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Clave no encontrada" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Clave no encontrada" });
    db.update(apiKeys).set({ active: body.data.active }).where(eq(apiKeys.id, id)).run();
    audit(req.authUser!.name, "api_key_estado", "api_key", id, { active: body.data.active });
    return { ok: true };
  });

  app.delete("/api/admin/api-keys/:id", { preHandler: admin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(apiKeys).where(eq(apiKeys.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Clave no encontrada" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Clave no encontrada" });
    db.delete(apiKeys).where(eq(apiKeys.id, id)).run();
    audit(req.authUser!.name, "api_key_eliminada", "api_key", id, null);
    return { ok: true };
  });

  // ── Webhooks ─────────────────────────────────────────────────────────────
  app.get("/api/admin/webhooks", { preHandler: admin }, async (req) => {
    const rows = db.select().from(webhookSubscriptions).where(scopeByCenter(webhookSubscriptions.centerId, req)).orderBy(desc(webhookSubscriptions.id)).limit(200).all();
    return rows.map((s) => ({ ...s, events: parseEvents(s.events) }));
  });

  const webhookSchema = z.object({
    name: z.string().min(3).max(80),
    url: z.string().url(),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
    active: z.boolean().optional(),
  });

  app.post("/api/admin/webhooks", { preHandler: admin }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = webhookSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const secret = newWebhookSecret();
    const row = db
      .insert(webhookSubscriptions)
      .values({
        name: body.data.name,
        url: body.data.url,
        events: JSON.stringify(body.data.events),
        secret,
        active: body.data.active ?? true,
        createdBy: req.authUser!.name,
        createdAt: now(),
        centerId: req.centerId!,
      })
      .returning()
      .get();
    audit(req.authUser!.name, "webhook_creado", "webhook", row.id, { name: row.name, url: row.url, events: body.data.events });
    // El secreto de firma solo se muestra una vez.
    return reply.code(201).send({ ...row, secret, events: body.data.events });
  });

  app.patch("/api/admin/webhooks/:id", { preHandler: admin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = webhookSchema.partial().safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const existing = db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Webhook no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Webhook no encontrado" });
    const patch: Record<string, unknown> = {};
    if (body.data.name !== undefined) patch.name = body.data.name;
    if (body.data.url !== undefined) patch.url = body.data.url;
    if (body.data.events !== undefined) patch.events = JSON.stringify(body.data.events);
    if (body.data.active !== undefined) patch.active = body.data.active;
    db.update(webhookSubscriptions).set(patch).where(eq(webhookSubscriptions.id, id)).run();
    audit(req.authUser!.name, "webhook_editado", "webhook", id, body.data);
    return { ok: true };
  });

  app.delete("/api/admin/webhooks/:id", { preHandler: admin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Webhook no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Webhook no encontrado" });
    db.delete(webhookSubscriptions).where(eq(webhookSubscriptions.id, id)).run();
    audit(req.authUser!.name, "webhook_eliminado", "webhook", id, null);
    return { ok: true };
  });

  app.post("/api/admin/webhooks/:id/test", { preHandler: admin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Webhook no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Webhook no encontrado" });
    const res = await sendTestWebhook(id);
    if (!res.ok) return reply.code(400).send({ error: res.message });
    return { ok: true, message: res.message };
  });
}