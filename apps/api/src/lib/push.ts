import webpush from "web-push";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/client.ts";
import { pushSubscriptions, users } from "../db/schema.ts";
import type { UserRole } from "@biomed/shared";

/**
 * Notificaciones push (Web Push) para la PWA instalada.
 *
 * Requiere credenciales VAPID en el entorno (VAPID_SUBJECT / VAPID_PUBLIC_KEY /
 * VAPID_PRIVATE_KEY). Cuando no están configuradas todo queda desactivado sin
 * errores: los endpoints devuelven `key: null`, los envíos son no-op y los
 * tests pueden ejecutarse sin VAPID. Genera claves con:
 *   npx web-push generate-vapid-keys
 */
const vapid = {
  subject: process.env.VAPID_SUBJECT ?? "",
  publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
  privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
};

export function vapidConfigured(): boolean {
  return Boolean(vapid.subject && vapid.publicKey && vapid.privateKey);
}

if (vapidConfigured()) {
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
}

/** Clave pública VAPID para que el cliente se suscriba (null si sin configurar). */
export function getVapidPublicKey(): string | null {
  return vapidConfigured() ? vapid.publicKey : null;
}

export interface PushMessage {
  title: string;
  body?: string;
  url?: string;
}

async function sendToEndpoint(endpoint: string, p256dh: string, auth: string, msg: PushMessage): Promise<void> {
  if (!vapidConfigured()) return;
  try {
    await webpush.sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(msg));
  } catch (err) {
    const code = (err as { statusCode?: number })?.statusCode;
    if (code === 404 || code === 410) {
      // Suscripción caducada/eliminada en el navegador: limpiar para no reintentar
      db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
    }
  }
}

export async function sendPushToUser(userId: number, msg: PushMessage): Promise<void> {
  const subs = db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).all();
  await Promise.all(subs.map((s) => sendToEndpoint(s.endpoint, s.p256dh, s.auth, msg)));
}

/** Notifica a todos los usuarios con los roles indicados (habitual: técnicos + admin).
 *  Desde la tanda 5, `centerId` limita los destinatarios al centro del evento. */
export async function sendPushToRoles(roles: UserRole[], msg: PushMessage, centerId?: number | null): Promise<void> {
  const conds = [inArray(users.role, roles)];
  if (centerId != null) conds.push(eq(users.centerId, centerId));
  const rows = db.select({ id: users.id }).from(users).where(and(...conds)).all();
  await Promise.all(rows.map((r) => sendPushToUser(r.id, msg)));
}

/**
 * Notifica al técnico asignado (o a técnicos+admin si el nombre no coincide
 * con ningún usuario activo). `assignedTo` guarda nombres de usuario.
 */
export async function sendPushToAssignees(name: string, msg: PushMessage): Promise<void> {
  const rows = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.name, name), inArray(users.role, ["tecnico", "admin"])))
    .all();
  if (rows.length === 0) {
    await sendPushToRoles(["tecnico", "admin"], msg);
    return;
  }
  await Promise.all(rows.map((r) => sendPushToUser(r.id, msg)));
}