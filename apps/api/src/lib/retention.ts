import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { auditLog, notifications } from "../db/schema.ts";

const DAY_MS = 24 * 3600 * 1000;

/**
 * Poda de registros históricos (docs/RENDIMIENTO.md · "retención de logs").
 *
 * Sin esta tarea las tablas de notificaciones y de auditoría crecen sin límite
 * y, al dejar de caber en caché, todos los listados que las tocan se degradan.
 *
 * - NOTIFICATIONS_RETENTION_DAYS (por defecto 180): borra notificaciones
 *   *leídas* más antiguas. Las pendientes/no leídas nunca se borran: pueden
 *   no haber llegado todavía al usuario. 0 desactiva la poda.
 * - AUDIT_RETENTION_DAYS (por defecto 0, desactivado): la auditoría es un
 *   registro de trazabilidad (ISO 9001 / RGPD) y solo se poda si el centro
 *   fija una retención legal explícita.
 */
export function pruneOldLogs(now = Date.now()): { notifications: number; audit: number } {
  const notifDays = Math.max(0, Number(process.env.NOTIFICATIONS_RETENTION_DAYS ?? 180));
  const auditDays = Math.max(0, Number(process.env.AUDIT_RETENTION_DAYS ?? 0));
  let prunedNotifications = 0;
  let prunedAudit = 0;

  if (notifDays > 0) {
    const cutoff = new Date(now - notifDays * DAY_MS).toISOString();
    prunedNotifications = db
      .delete(notifications)
      .where(and(eq(notifications.read, true), lt(notifications.createdAt, cutoff)))
      .run().changes;
  }

  if (auditDays > 0) {
    const cutoff = new Date(now - auditDays * DAY_MS).toISOString();
    prunedAudit = db.delete(auditLog).where(lt(auditLog.createdAt, cutoff)).run().changes;
  }

  if (prunedNotifications > 0 || prunedAudit > 0) {
    console.log(`[retención] Poda: ${prunedNotifications} notificaciones leídas, ${prunedAudit} entradas de auditoría`);
  }
  return { notifications: prunedNotifications, audit: prunedAudit };
}

/** Tamaño actual de las tablas con retención (para diagnóstico/métricas). */
export function retentionSizes(): { notifications: number; auditLog: number } {
  const n = db.select({ n: sql<number>`count(*)` }).from(notifications).get()?.n ?? 0;
  const a = db.select({ n: sql<number>`count(*)` }).from(auditLog).get()?.n ?? 0;
  return { notifications: n, auditLog: a };
}
