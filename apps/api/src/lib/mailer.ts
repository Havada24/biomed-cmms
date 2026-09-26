import nodemailer from "nodemailer";
import { and, eq } from "drizzle-orm";
import type { SmtpSettings, UserRole } from "@biomed/shared";
import { smtpSettingsSchema, defaultSmtpSettings } from "@biomed/shared";
import { db, now } from "../db/client.ts";
import { appSettings, notifications, users } from "../db/schema.ts";

export async function getSmtpSettings(centerId?: number | null): Promise<SmtpSettings> {
  const conds = [eq(appSettings.key, "smtp")];
  if (centerId != null) conds.push(eq(appSettings.centerId, centerId));
  const row = db.select().from(appSettings).where(and(...conds)).get();
  if (!row) return { ...defaultSmtpSettings };
  const parsed = smtpSettingsSchema.safeParse(JSON.parse(row.value));
  return parsed.success ? parsed.data : { ...defaultSmtpSettings };
}

export async function saveSmtpSettings(settings: SmtpSettings, centerId?: number | null): Promise<void> {
  const cid = centerId ?? 1;
  db.insert(appSettings)
    .values({ key: "smtp", centerId: cid, value: JSON.stringify(settings) })
    .onConflictDoUpdate({ target: [appSettings.key, appSettings.centerId], set: { value: JSON.stringify(settings) } })
    .run();
}

/** Envío directo con nodemailer. Lanza error si falla. */
export async function sendEmail(
  settings: SmtpSettings,
  to: string,
  subject: string,
  text: string,
  attachments?: Array<{ filename: string; path: string }>
): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
  });
  await transporter.sendMail({
    from: settings.from || settings.user || "biomed@localhost",
    to,
    subject,
    text,
    attachments,
  });
}

export type NotificationType = "aviso" | "ot" | "test" | "sistema";

/**
 * Registra una notificación para cada usuario activo con los roles indicados
 * y la envía por email si hay SMTP configurado. Sin SMTP queda en estado
 * "pendiente" (visible en el panel de configuración).
 */
export async function notifyRecipients(
  type: NotificationType,
  title: string,
  message: string,
  roles: UserRole[] = ["tecnico", "admin"],
  centerId?: number | null
): Promise<number> {
  const targets = db
    .select()
    .from(users)
    .all()
    .filter((u) => u.active && roles.includes(u.role as UserRole) && (centerId == null || u.centerId === centerId));

  const smtp = await getSmtpSettings(centerId);
  let sent = 0;
  for (const target of targets) {
    const row = db
      .insert(notifications)
      .values({ type, title, message, recipient: target.email, status: "pendiente", centerId: centerId ?? 1, createdAt: now(), sentAt: null })
      .returning()
      .get();

    if (!smtp.host) continue; // queda pendiente hasta configurar SMTP
    try {
      await sendEmail(smtp, target.email, `[Biomed CMMS] ${title}`, message);
      db.update(notifications).set({ status: "enviado", sentAt: now() }).where(eq(notifications.id, row.id)).run();
      sent++;
    } catch {
      db.update(notifications).set({ status: "error", sentAt: now() }).where(eq(notifications.id, row.id)).run();
    }
  }
  return sent;
}