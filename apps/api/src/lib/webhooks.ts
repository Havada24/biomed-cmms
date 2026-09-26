import { createHmac, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, now } from "../db/client.ts";
import { webhookSubscriptions } from "../db/schema.ts";

/**
 * Webhooks de salida: POST firmado (HMAC-SHA256) a las URLs suscritas cuando
 * ocurre un evento de negocio. El envío es asíncrono (fire-and-forget) y no
 * bloquea la petición que lo origina.
 *
 * Cabeceras del POST:
 *   X-Biomed-Event:     <evento>
 *   X-Biomed-Signature: sha256=<hmac del body con el secreto de la suscripción>
 *   Content-Type:       application/json
 *
 * Body: { event, payload, sentAt }
 */

export const WEBHOOK_EVENTS = [
  "wo.completed",
  "aviso.created",
  "parts.low_stock",
  "nc.created",
  "po.received",
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export function parseEvents(raw: string): WebhookEvent[] {
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as WebhookEvent[]) : [];
  } catch {
    return [];
  }
}

export function newWebhookSecret(): string {
  return randomBytes(16).toString("hex");
}

interface Delivery {
  success: boolean;
  status: number | null;
  error?: string;
}

type SubscriptionRow = {
  id: number;
  url: string;
  secret: string;
  events: string;
  succeededCount: number;
  failedCount: number;
};

async function deliver(s: SubscriptionRow, event: string, payload: Record<string, unknown>): Promise<Delivery> {
  const body = JSON.stringify({ event, payload, sentAt: new Date().toISOString() });
  const sig = createHmac("sha256", s.secret).update(body).digest("hex");
  try {
    const res = await fetch(s.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Biomed-Event": event,
        "X-Biomed-Signature": `sha256=${sig}`,
        "User-Agent": "biomed-cmms/1.0",
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    return { success: res.ok, status: res.status };
  } catch (err) {
    return { success: false, status: null, error: err instanceof Error ? err.message : "error de red" };
  }
}

/** Cuenta el resultado y actualiza el subscription (no lanza nunca). */
function record(s: SubscriptionRow, d: Delivery) {
  try {
    db.update(webhookSubscriptions)
      .set({
        lastTriggeredAt: now(),
        lastStatus: d.status,
        succeededCount: d.success ? s.succeededCount + 1 : s.succeededCount,
        failedCount: d.success ? s.failedCount : s.failedCount + 1,
      })
      .where(eq(webhookSubscriptions.id, s.id))
      .run();
  } catch {
    /* best effort */
  }
}

/**
 * Envía un evento a las suscripciones activas del centro indicado que lo tengan
 * marcado. `centerId` nulo dispara en todos los centros (útil para acciones
 * globales de superadmin); los eventos de negocio siempre pasan su centro.
 */
export async function triggerWebhooks(
  event: WebhookEvent,
  payload: Record<string, unknown>,
  centerId?: number | null
): Promise<void> {
  let subs: SubscriptionRow[];
  try {
    const conds = [eq(webhookSubscriptions.active, true)];
    if (centerId != null) conds.push(eq(webhookSubscriptions.centerId, centerId));
    subs = db
      .select({
        id: webhookSubscriptions.id,
        url: webhookSubscriptions.url,
        secret: webhookSubscriptions.secret,
        events: webhookSubscriptions.events,
        succeededCount: webhookSubscriptions.succeededCount,
        failedCount: webhookSubscriptions.failedCount,
      })
      .from(webhookSubscriptions)
      .where(and(...conds))
      .all();
  } catch {
    return;
  }
  const targets = subs.filter((s) => parseEvents(s.events).includes(event));
  await Promise.all(
    targets.map(async (s) => {
      const d = await deliver(s, event, payload);
      record(s, d);
    })
  );
}

/** Envío directo de prueba desde Configuración (evento "test" con payload de ejemplo). */
export async function sendTestWebhook(id: number): Promise<{ ok: boolean; message: string }> {
  const s = db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, id)).get();
  if (!s) return { ok: false, message: "Webhook no encontrado" };
  const d = await deliver(
    { ...s, events: s.events },
    "test",
    { message: "Evento de prueba desde Biomed CMMS", timestamp: new Date().toISOString() }
  );
  record(s, d);
  if (d.success) return { ok: true, message: `Entregado (HTTP ${d.status})` };
  return { ok: false, message: `Fallo en la entrega: ${d.error ?? `HTTP ${d.status}`}` };
}