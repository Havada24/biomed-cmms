import { db, now } from "../db/client.ts";
import { notifications } from "../db/schema.ts";
import type { UserRole } from "@biomed/shared";

/**
 * Notificación in-app (campana del layout). Se inserta una fila por rol;
 * `recipient` = "role:<rol>" para filtrarlas por usuario en /api/notifications/mine.
 * No envía email: es el canal interno. Los emails usan notifyRecipients (mailer.ts).
 */
export function notifyInApp(
  type: string,
  title: string,
  message: string | null,
  roles: UserRole[] = ["tecnico", "admin"]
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
        createdAt: now(),
        sentAt: null,
      })
      .run();
  }
}