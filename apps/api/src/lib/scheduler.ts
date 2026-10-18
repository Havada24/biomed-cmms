import { and, eq, gt, isNotNull, gte, lte, sql } from "drizzle-orm";
import { db, now, addDays } from "../db/client.ts";
import {
  calibrationInstruments,
  contracts,
  equipment,
  notifications,
  parts,
  pmSchedules,
  woChecklistItems,
  workOrders,
} from "../db/schema.ts";
import { notifyAll } from "./notify.ts";
import { audit } from "./audit.ts";
import { pruneOldLogs } from "./retention.ts";
import { getSetting, setSetting } from "./settings.ts";
import { backupDatabase } from "./backup.ts";
import path from "node:path";

const DAY = 24 * 3600 * 1000;

/** Intervalo entre copias de seguridad automáticas (BACKUP_INTERVAL_HOURS, por defecto 24 h). */
const BACKUP_INTERVAL_MS = Math.max(1, Number(process.env.BACKUP_INTERVAL_HOURS ?? 24)) * 3600 * 1000;

/** Evita duplicados: ¿existe ya una notificación del mismo tipo/título en la ventana? */
function recentNotification(type: string, title: string, withinMs: number, centerId?: number | null): boolean {
  const since = new Date(Date.now() - withinMs).toISOString();
  const dup = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.type, type), eq(notifications.title, title), gt(notifications.createdAt, since), centerId == null ? undefined : eq(notifications.centerId, centerId)))
    .get();
  return Boolean(dup);
}

function runPmDue(): void {
  const today = now();
  // Filtro en SQL (índice de next_due): antes se cargaban todos los planes y
  // se filtraban en memoria cada 6 horas.
  const scheds = db.select().from(pmSchedules).where(lte(pmSchedules.nextDue, today)).all();

  for (const s of scheds) {
    // Si ya existe una OT preventiva abierta para este plan, no volvemos a crearla
    const open = db
      .select({ id: workOrders.id })
      .from(workOrders)
      .where(
        and(
          eq(workOrders.pmScheduleId, s.id),
          sql`${workOrders.status} NOT IN ('completada','cancelada')`
        )
      )
      .get();
    if (open) continue;

    const eqRow = db.select().from(equipment).where(eq(equipment.id, s.equipmentId)).get();
    const wo = db
      .insert(workOrders)
      .values({
        equipmentId: s.equipmentId,
        type: "preventiva",
        status: "pendiente",
        priority: eqRow?.riskClass === "alto" ? "alta" : "media",
        assignedTo: null,
        openedBy: "Sistema PM",
        description: `${s.title}\nComprobaciones: ${s.templateChecks.join(" · ")}`,
        source: "pm",
        createdAt: today,
        pmScheduleId: s.id,
        centerId: s.centerId,
      })
      .returning()
      .get();

    if (s.templateChecks.length > 0) {
      db.insert(woChecklistItems)
        .values(s.templateChecks.map((label) => ({ workOrderId: wo.id, label, done: false, note: null })))
        .run();
    }

    db.update(pmSchedules)
      .set({ lastRun: today, nextDue: addDays(today, s.intervalDays) })
      .where(eq(pmSchedules.id, s.id))
      .run();

    audit("Sistema PM", "pm_automatico", "pm_schedule", s.id, { workOrderId: wo.id, title: s.title });

    const title = `Nueva OT preventiva: ${s.title}`;
    if (!recentNotification("ot", title, DAY, s.centerId)) {
      void notifyAll("ot", title, eqRow ? `${eqRow.name} (${eqRow.brand} ${eqRow.model})\nTipo: preventiva · Prioridad: ${wo.priority}` : null, ["tecnico", "admin"], s.centerId);
    }
  }
}

function runContracts(): void {
  const t = Date.now();
  const today = new Date(t).toISOString();
  const in60 = new Date(t + 60 * DAY).toISOString();
  // Rango de vencimiento en SQL (índice de end_date), no la tabla entera.
  const rows = db
    .select()
    .from(contracts)
    .where(and(isNotNull(contracts.endDate), gte(contracts.endDate, today), lte(contracts.endDate, in60)))
    .all();

  for (const c of rows) {
    const title = `Contrato a vencer: ${c.supplier}`;
    if (!recentNotification("aviso", title, DAY, c.centerId)) {
      const days = Math.ceil((new Date(c.endDate!).getTime() - t) / DAY);
      void notifyAll("aviso", title, `Vence en ${days} día(s). Tipo: ${c.type}`, ["tecnico", "admin"], c.centerId);
    }
  }
}

function runPartsLow(): void {
  // Filtro de stock mínimo en SQL (índice de stock) en lugar de la tabla entera.
  const rows = db.select().from(parts).where(lte(parts.stock, parts.minStock)).all();
  for (const p of rows) {
    const title = `Repuesto bajo mínimo: ${p.name}`;
    if (!recentNotification("aviso", title, DAY, p.centerId)) {
      void notifyAll("aviso", title, `Stock: ${p.stock} ${p.unit} · mínimo ${p.minStock} ${p.unit}`, ["tecnico", "admin"], p.centerId);
    }
  }
}

function runCalibrationDue(): void {
  // Vencimiento en SQL (índice de next_due): los instrumentos vencidos salen
  // directamente del índice sin recorrer la tabla entera.
  const rows = db.select().from(calibrationInstruments).where(lte(calibrationInstruments.nextDue, now())).all();
  for (const i of rows) {
    const title = `Calibración vencida: ${i.name}`;
    if (!recentNotification("test", title, DAY, i.centerId)) {
      void notifyAll("test", title, `Instrumento ${i.brand} ${i.model} · serie ${i.serial}`, ["tecnico", "admin"], i.centerId);
    }
  }
}

/**
 * Copia de seguridad automática programada (retiene 7 días y verifica la
 * integridad de cada copia). El gatillo es temporal: no vuelve a ejecutarse
 * hasta que pase BACKUP_INTERVAL_HOURS desde la última copia registrada en
 * app_settings (clave backup_last_automatic).
 */
async function runAutomaticBackup(): Promise<void> {
  try {
    const last = getSetting("backup_last_automatic");
    if (last && Date.now() - new Date(last).getTime() < BACKUP_INTERVAL_MS) return;
    const result = await backupDatabase();
    setSetting("backup_last_automatic", new Date().toISOString());
    audit("Sistema", "backup_bd_automatico", "system", null, {
      file: path.basename(result.path),
      size: result.size,
      integrity: result.integrity,
    });
    console.log(`[scheduler] Copia de seguridad automática creada: ${path.basename(result.path)} (${(result.size / 1024 / 1024).toFixed(2)} MB, integridad ${result.integrity})`);
  } catch (err) {
    // Una BD sin tablas (arranque sin migrar) o un disco lleno no debe tumbar
    // el proceso: el backup es best-effort y se reintentará en la próxima pasada.
    console.error("[scheduler] Falló el backup automático de la BD:", err);
  }
}

/** Ejecuta todas las tareas programadas (PM, contratos, repuestos, calibraciones, poda, backup). */
export function runScheduledTasks(): void {
  try {
    runPmDue();
    runContracts();
    runPartsLow();
    runCalibrationDue();
  } catch (err) {
    console.error("[scheduler]", err);
  }
  // Poda de logs (notificaciones leídas / auditoría si hay retención fijada).
  // Es idempotente y acotada: cada pasada solo borra lo que quedó por debajo
  // del corte desde la pasada anterior.
  try {
    pruneOldLogs();
  } catch (err) {
    console.error("[scheduler] Falló la poda de logs:", err);
  }
  // Las tareas se ejecutan en background; cualquier rechazo se captura aquí
  // para que no se convierta en un unhandled rejection que mate el proceso.
  void runAutomaticBackup().catch((err) => console.error("[scheduler] Falló el backup automático de la BD:", err));
}

let started = false;

/** Arranca el scheduler: una pasada inmediata y luego cada 6 horas. */
export function startScheduler(): void {
  if (started) return;
  started = true;
  runScheduledTasks();
  const interval = setInterval(runScheduledTasks, 6 * 3600 * 1000);
  interval.unref?.();
}