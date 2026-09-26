import { db, now } from "../db/client.ts";
import { notifications } from "../db/schema.ts";
import type { UserRole } from "@biomed/shared";
import { notifyRecipients } from "./mailer.ts";
import type { NotificationType } from "./mailer.ts";

/**
 * Notificación in-app (campana del layout). Se inserta una fila por rol;
 * `recipient` = "role:<rol>" para filtrarlas por usuario en /api/notifications/mine.
 * No envía email: es el canal interno. Los emails usan notifyRecipients (mailer.ts).
 * Desde la tanda 5 las notificaciones llevan el centro que las originó para no
 * mezclar eventos entre centros.
 */
export function notifyInApp(
  type: string,
  title: string,
  message: string | null,
  roles: UserRole[] = ["tecnico", "admin"],
  centerId?: number | null
): void {
  for (const role of roles) {
    db.insert(notifications)
      .values({
        type,
        title,
        message,
        recipient: `role:${role}`,
        status: "pendiente",
        read: false,
        centerId: centerId ?? 1,
        createdAt: now(),
        sentAt: null,
      })
      .run();
  }
}

/**
 * Aviso doble: campana in-app + email (si hay SMTP configurado).
 * Es el canal que usa el scheduler para que las alertas lleguen por correo.
 */
export async function notifyAll(
  type: NotificationType,
  title: string,
  message: string | null,
  roles: UserRole[] = ["tecnico", "admin"],
  centerId?: number | null
): Promise<number> {
  notifyInApp(type, title, message, roles, centerId);
  return notifyRecipients(type, title, message ?? "", roles, centerId);
}