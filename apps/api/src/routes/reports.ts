import type { FastifyInstance } from "fastify";
import { count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { equipment, parts, partUsages, pmSchedules, workOrders } from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import { getCenterSettings } from "../lib/settings.ts";
import { buildAnualRd1616, buildFiabilidad } from "../lib/rd1616.ts";

const MONTH_NAMES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const woColumnsLite = {
  id: workOrders.id,
  equipmentId: workOrders.equipmentId,
  type: workOrders.type,
  priority: workOrders.priority,
  signedBy: workOrders.signedBy,
  description: workOrders.description,
  resolution: workOrders.resolution,
  cost: workOrders.cost,
  hours: workOrders.hours,
  closedAt: workOrders.closedAt,
  centerId: workOrders.centerId,
};

export async function reportRoutes(app: FastifyInstance) {
  // Agregados para el panel de informes: series mensuales, por servicio y cumplimiento PM
  app.get("/api/reports", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const centerId = req.centerId;
    const wos = centerId == null ? db.select().from(workOrders).all() : db.select().from(workOrders).where(eq(workOrders.centerId, centerId)).all();
    const pms = centerId == null ? db.select().from(pmSchedules).all() : db.select().from(pmSchedules).where(eq(pmSchedules.centerId, centerId)).all();
    const eqs = centerId == null ? db.select().from(equipment).all() : db.select().from(equipment).where(eq(equipment.centerId, centerId)).all();
    const eqDept = new Map(eqs.map((e) => [e.id, e.department]));

    // ── Serie mensual (últimos 6 meses) ──
    const nowDate = new Date();
    const byMonth: Record<string, { key: string; label: string; completadas: number; coste: number; horas: number }> = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      byMonth[key] = { key, label: `${MONTH_NAMES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, completadas: 0, coste: 0, horas: 0 };
    }
    for (const wo of wos) {
      const closed = wo.closedAt ?? (wo.status === "completada" ? wo.createdAt : null);
      if (!closed) continue;
      const d = new Date(closed);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (byMonth[key]) {
        byMonth[key].completadas += wo.status === "completada" ? 1 : 0;
        byMonth[key].coste += wo.cost ?? 0;
        byMonth[key].horas += wo.hours ?? 0;
      }
    }

    // ── Por servicio ──
    const byService: Record<string, { service: string; ots: number; coste: number; averias: number }> = {};
    for (const wo of wos) {
      const svc = eqDept.get(wo.equipmentId) ?? "Desconocido";
      byService[svc] ??= { service: svc, ots: 0, coste: 0, averias: 0 };
      byService[svc].ots++;
      byService[svc].coste += wo.cost ?? 0;
      if (wo.type === "correctiva") byService[svc].averias++;
    }

    // ── Cumplimiento del plan PM ──
    const today = Date.now();
    const pmState = { alDia: 0, proximo: 0, vencido: 0 };
    for (const p of pms) {
      const t = new Date(p.nextDue).getTime();
      if (t < today) pmState.vencido++;
      else if (t - today < 7 * 24 * 3600 * 1000) pmState.proximo++;
      else pmState.alDia++;
    }
    const total = Math.max(1, pms.length);
    const pct = Math.round(((pmState.alDia + pmState.proximo) / total) * 100);

    return {
      byMonth: Object.values(byMonth),
      byService: Object.values(byService).sort((a, b) => b.ots - a.ots),
      cumplimientoPm: { ...pmState, pct },
      totals: {
        ots: wos.length,
        completadas: wos.filter((w) => w.status === "completada").length,
        coste: wos.reduce((acc, w) => acc + (w.cost ?? 0), 0),
        horas: wos.reduce((acc, w) => acc + (w.hours ?? 0), 0),
      },
    };
  });

  // Informe TCO: coste real por equipo (OTs + repuestos consumidos + horas).
  // Agregación en SQL (SUM/COUNT + GROUP BY): antes traíamos todas las OTs y
  // todos los consumos a JS y sumábamos en bucle.
  app.get("/api/reports/cost-per-equipment", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const centerId = req.centerId;
    const eqs = centerId == null ? db.select().from(equipment).all() : db.select().from(equipment).where(eq(equipment.centerId, centerId)).all();

    const woAgg = db
      .select({
        equipmentId: workOrders.equipmentId,
        ots: count(),
        horas: sql<number>`coalesce(sum(${workOrders.hours}), 0)`,
        costeOts: sql<number>`coalesce(sum(${workOrders.cost}), 0)`,
      })
      .from(workOrders)
      .where(centerId == null ? undefined : eq(workOrders.centerId, centerId))
      .groupBy(workOrders.equipmentId)
      .all();

    const usageAgg = db
      .select({
        equipmentId: partUsages.equipmentId,
        costeRepuestos: sql<number>`coalesce(sum(${parts.unitCost} * ${partUsages.qty}), 0)`,
      })
      .from(partUsages)
      .leftJoin(parts, eq(partUsages.partId, parts.id))
      .where(centerId == null ? undefined : eq(parts.centerId, centerId))
      .groupBy(partUsages.equipmentId)
      .all();

    const wosByEq = new Map(woAgg.map((w) => [w.equipmentId, w]));
    const usageByEq = new Map(usageAgg.map((u) => [u.equipmentId, u]));

    const rows = eqs.map((e) => {
      const wo = wosByEq.get(e.id);
      const us = usageByEq.get(e.id);
      const costeOts = wo?.costeOts ?? 0;
      const costeRepuestos = us?.costeRepuestos ?? 0;
      return {
        equipmentId: e.id,
        name: e.name,
        inventoryNo: e.inventoryNo,
        department: e.department,
        ots: wo?.ots ?? 0,
        horas: wo?.horas ?? 0,
        costeOts,
        costeRepuestos,
        costeTotal: costeOts + costeRepuestos,
      };
    });

    return rows.filter((r) => r.ots > 0 || r.costeRepuestos > 0).sort((a, b) => b.costeTotal - a.costeTotal);
  });

  // Informe anual RD 1616/2009: cobertura de verificaciones por servicio
  app.get("/api/reports/anual-rd1616", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    return buildAnualRd1616(new Date().getFullYear(), req.centerId);
  });

  // Fiabilidad por clase de riesgo (MTBF/MTTR por equipo)
  app.get("/api/reports/fiabilidad", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    return buildFiabilidad(req.centerId);
  });

  // Informe de visita / cierre de servicio: OTs cerradas en un día, repuestos
  // consumidos y resumen económico (se imprime como documento de auditoría).
  app.get("/api/reports/visita", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const q = z
      .object({
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "fecha con formato YYYY-MM-DD"),
        tecnico: z.string().optional(),
      })
      .safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "Parámetros inválidos: fecha (YYYY-MM-DD) requerida" });

    const { fecha, tecnico } = q.data;
    const closed = db
      .select({
        ...woColumnsLite,
        equipmentName: equipment.name,
        inventoryNo: equipment.inventoryNo,
        department: equipment.department,
      })
      .from(workOrders)
      .innerJoin(equipment, eq(workOrders.equipmentId, equipment.id))
      .all()
      .filter((w) => w.closedAt?.startsWith(fecha) === true)
      .filter((w) => req.centerId == null || w.centerId === req.centerId);

    const rows = (tecnico ? closed.filter((w) => w.signedBy === tecnico) : closed).sort((a, b) =>
      (a.closedAt ?? "").localeCompare(b.closedAt ?? "")
    );

    const ots = rows.map((w) => ({
      id: w.id,
      equipmentId: w.equipmentId,
      equipmentName: w.equipmentName,
      inventoryNo: w.inventoryNo,
      department: w.department,
      type: w.type,
      priority: w.priority,
      description: w.description,
      resolution: w.resolution,
      signedBy: w.signedBy,
      hours: w.hours,
      cost: w.cost,
    }));

    // Repuestos consumidos en esas OTs
    const woIds = rows.map((w) => w.id);
    const usages = woIds.length
      ? db
          .select({
            partId: partUsages.partId,
            workOrderId: partUsages.workOrderId,
            qty: partUsages.qty,
            partName: parts.name,
            unitCost: parts.unitCost,
          })
          .from(partUsages)
          .innerJoin(parts, eq(partUsages.partId, parts.id))
          .all()
          .filter((u) => u.workOrderId != null && woIds.includes(u.workOrderId))
      : [];
    const repuestosMap = new Map<number, { partName: string; qty: number; unitCost: number | null; importe: number }>();
    for (const u of usages) {
      const prev = repuestosMap.get(u.partId) ?? { partName: u.partName, qty: 0, unitCost: u.unitCost, importe: 0 };
      prev.qty += u.qty;
      prev.importe += (u.unitCost ?? 0) * u.qty;
      repuestosMap.set(u.partId, prev);
    }
    const repuestos = [...repuestosMap.values()];

    const costeOts = rows.reduce((s, w) => s + (w.cost ?? 0), 0);
    const horas = rows.reduce((s, w) => s + (w.hours ?? 0), 0);
    const costeRepuestos = repuestos.reduce((s, r) => s + r.importe, 0);

    return {
      fecha,
      centro: getCenterSettings(req.centerId),
      tecnico: tecnico ?? null,
      ots,
      repuestos,
      totales: { ots: ots.length, horas: Math.round(horas * 10) / 10, costeOts, costeRepuestos, costeTotal: costeOts + costeRepuestos },
    };
  });
}