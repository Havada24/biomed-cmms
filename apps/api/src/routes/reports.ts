import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { equipment, parts, partUsages, pmSchedules, workOrders } from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import { buildAnualRd1616, buildFiabilidad } from "../lib/rd1616.ts";

const MONTH_NAMES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export async function reportRoutes(app: FastifyInstance) {
  // Agregados para el panel de informes: series mensuales, por servicio y cumplimiento PM
  app.get("/api/reports", { preHandler: requireRole("admin", "tecnico") }, async () => {
    const wos = db.select().from(workOrders).all();
    const pms = db.select().from(pmSchedules).all();
    const eqs = db.select().from(equipment).all();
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

  // Informe TCO: coste real por equipo (OTs + repuestos consumidos + horas)
  app.get("/api/reports/cost-per-equipment", { preHandler: requireRole("admin", "tecnico") }, async () => {
    const eqs = db.select().from(equipment).all();
    const wos = db.select().from(workOrders).all();
    const usages = db
      .select({
        partId: partUsages.partId,
        equipmentId: partUsages.equipmentId,
        qty: partUsages.qty,
        unitCost: parts.unitCost,
        partName: parts.name,
      })
      .from(partUsages)
      .leftJoin(parts, eq(partUsages.partId, parts.id))
      .all();

    const rows = new Map<number, { equipmentId: number; name: string; inventoryNo: string | null; department: string; ots: number; horas: number; costeOts: number; costeRepuestos: number; costeTotal: number }>();
    for (const e of eqs) {
      rows.set(e.id, {
        equipmentId: e.id,
        name: e.name,
        inventoryNo: e.inventoryNo,
        department: e.department,
        ots: 0,
        horas: 0,
        costeOts: 0,
        costeRepuestos: 0,
        costeTotal: 0,
      });
    }
    for (const wo of wos) {
      const r = rows.get(wo.equipmentId);
      if (!r) continue;
      r.ots++;
      r.horas += wo.hours ?? 0;
      r.costeOts += wo.cost ?? 0;
    }
    for (const u of usages) {
      const r = u.equipmentId ? rows.get(u.equipmentId) : null;
      if (!r) continue;
      r.costeRepuestos += (u.unitCost ?? 0) * u.qty;
    }
    for (const r of rows.values()) r.costeTotal = r.costeOts + r.costeRepuestos;

    return [...rows.values()]
      .filter((r) => r.ots > 0 || r.costeRepuestos > 0)
      .sort((a, b) => b.costeTotal - a.costeTotal);
  });

  // Informe anual RD 1616/2009: cobertura de verificaciones por servicio
  app.get("/api/reports/anual-rd1616", { preHandler: requireRole("admin", "tecnico") }, async () => {
    return buildAnualRd1616(new Date().getFullYear());
  });

  // Fiabilidad por clase de riesgo (MTBF/MTTR por equipo)
  app.get("/api/reports/fiabilidad", { preHandler: requireRole("admin", "tecnico") }, async () => {
    return buildFiabilidad();
  });
}