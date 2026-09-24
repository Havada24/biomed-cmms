import { and, eq, gt, sql } from "drizzle-orm";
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
import { notifyInApp } from "./notify.ts";
import { audit } from "./audit.ts";

const DAY = 24 * 3600 * 1000;

/** Evita duplicados: ¿existe ya una notificación del mismo tipo/título en la ventana? */
function recentNotification(type: string, title: string, withinMs: number): boolean {
  const since = new Date(Date.now() - withinMs).toISOString();
  const dup = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.type, type), eq(notifications.title, title), gt(notifications.createdAt, since)))
    .get();
  return Boolean(dup);
}

function runPmDue(): void {
  const today = now();
  const scheds = db.select().from(pmSchedules).all().filter((s) => new Date(s.nextDue).getTime() <= Date.now());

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
    if (!recentNotification("pm_creada", title, DAY)) {
      notifyInApp("pm_creada", title, eqRow ? `${eqRow.name} (${eqRow.brand} ${eqRow.model})` : null, ["tecnico", "admin"]);
    }
  }
}

function runContracts(): void {
  const t = Date.now();
  const rows = db
    .select()
    .from(contracts)
    .all()
    .filter((c) => {
      const end = c.endDate ? new Date(c.endDate).getTime() : null;
      return end != null && end >= t && end - t <= 60 * DAY;
    });

  for (const c of rows) {
    const title = `Contrato a vencer: ${c.supplier}`;
    if (!recentNotification("contrato_vencer", title, DAY)) {
      const days = Math.ceil((new Date(c.endDate!).getTime() - t) / DAY);
      notifyInApp("contrato_vencer", title, `Vence en ${days} día(s). Tipo: ${c.type}`, ["tecnico", "admin"]);
    }
  }
}

function runPartsLow(): void {
  const rows = db.select().from(parts).all().filter((p) => p.stock <= p.minStock);
  for (const p of rows) {
    const title = `Repuesto bajo mínimo: ${p.name}`;
    if (!recentNotification("repuesto_bajo_minimo", title, DAY)) {
      notifyInApp("repuesto_bajo_minimo", title, `Stock: ${p.stock} ${p.unit} · mínimo ${p.minStock} ${p.unit}`, ["tecnico", "admin"]);
    }
  }
}

function runCalibrationDue(): void {
  const rows = db.select().from(calibrationInstruments).all().filter((i) => new Date(i.nextDue).getTime() <= Date.now());
  for (const i of rows) {
    const title = `Calibración vencida: ${i.name}`;
    if (!recentNotification("calibracion_vencida", title, DAY)) {
      notifyInApp("calibracion_vencida", title, `Instrumento ${i.brand} ${i.model} · serie ${i.serial}`, ["tecnico", "admin"]);
    }
  }
}

/** Ejecuta todas las tareas programadas (PM, contratos, repuestos, calibraciones). */
export function runScheduledTasks(): void {
  try {
    runPmDue();
    runContracts();
    runPartsLow();
    runCalibrationDue();
  } catch (err) {
    console.error("[scheduler]", err);
  }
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