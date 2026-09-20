import type { FastifyInstance } from "fastify";
import { db } from "../db/client.ts";
import { equipment, pmSchedules, workOrders } from "../db/schema.ts";
import { requireRole } from "../auth.ts";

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
}