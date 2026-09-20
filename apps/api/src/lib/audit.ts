import { db, now } from "../db/client.ts";
import { auditLog } from "../db/schema.ts";

/**
 * Registra una acción en el log de auditoría (inmutable: solo insert).
 */
export function audit(
  actor: string,
  action: string,
  entityType: string | null = null,
  entityId: number | null = null,
  details: Record<string, unknown> | string | null = null
): void {
  db.insert(auditLog)
    .values({
      actor,
      action,
      entityType,
      entityId,
      details: details === null ? null : typeof details === "string" ? details : JSON.stringify(details),
      createdAt: now(),
    })
    .run();
}