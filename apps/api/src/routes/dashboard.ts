import type { FastifyInstance } from "fastify";
import { eq, gte, sql } from "drizzle-orm";
import { db, now } from "../db/client.ts";
import { equipment, pmSchedules, serviceRequests, workOrders } from "../db/schema.ts";
import { requireAuth } from "../auth.ts";

export async function dashboardRoutes(app: FastifyInstance) {
  app.get("/api/dashboard", { preHandler: requireAuth }, async (req) => {
    const scope = req.centerId == null ? undefined : req.centerId;
    const eqs = scope == null ? db.select().from(equipment).all() : db.select().from(equipment).where(eq(equipment.centerId, scope)).all();
    const wos = scope == null ? db.select().from(workOrders).all() : db.select().from(workOrders).where(eq(workOrders.centerId, scope)).all();
    const pms = scope == null ? db.select().from(pmSchedules).all() : db.select().from(pmSchedules).where(eq(pmSchedules.centerId, scope)).all();
    const reqs = scope == null ? db.select().from(serviceRequests).all() : db.select().from(serviceRequests).where(eq(serviceRequests.centerId, scope)).all();

    // Exclusión de equipos dados de baja (expediente archivado)
    const activos = eqs.filter((e) => e.status !== "baja");
    const byStatus = (s: string) => activos.filter((e) => e.status === s).length;

    const porServicio: Record<string, number> = {};
    for (const e of activos) porServicio[e.department] = (porServicio[e.department] ?? 0) + 1;

    const abiertas = wos.filter((w) => !["completada", "cancelada"].includes(w.status));
    const completadas = wos.filter((w) => w.closedAt);
    const thisMonth = new Date();
    const completadasMes = completadas.filter((w) => {
      const d = new Date(w.closedAt!);
      return d.getMonth() === thisMonth.getMonth() && d.getFullYear() === thisMonth.getFullYear();
    }).length;

    // MTTR: media de horas de las OTs completadas con horas registradas
    const withHours = completadas.filter((w) => w.hours != null);
    const mttrHoras = withHours.length
      ? withHours.reduce((acc, w) => acc + (w.hours ?? 0), 0) / withHours.length
      : 0;

    // Coste medio de OT completada
    const withCost = completadas.filter((w) => w.cost != null);
    const costeMedio = withCost.length
      ? Math.round((withCost.reduce((acc, w) => acc + (w.cost ?? 0), 0) / withCost.length) * 100) / 100
      : 0;

    // MTBF (simplificado): media de días entre cierres consecutivos por equipo
    const correctiveClosed = completadas.filter((w) => w.type === "correctiva").sort((a, b) => a.closedAt!.localeCompare(b.closedAt!));
    let mtbfDias = 0;
    if (correctiveClosed.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < correctiveClosed.length; i++) {
        intervals.push(
          (new Date(correctiveClosed[i].closedAt!).getTime() - new Date(correctiveClosed[i - 1].closedAt!).getTime()) / 86400000
        );
      }
      mtbfDias = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    }

    const today = Date.now();
    const vencido = pms.filter((p) => new Date(p.nextDue).getTime() < today).length;
    const proximo = pms.filter((p) => {
      const t = new Date(p.nextDue).getTime();
      return t >= today && t - today < 7 * 86400000;
    }).length;
    const alDia = pms.length - vencido - proximo;
    const cumplimiento = pms.length ? Math.round(((alDia + proximo) / pms.length) * 100) : 0;

    const abiertos = reqs.filter((r) => r.status === "abierto").length;

    return {
      equipment: { total: activos.length, operativo: byStatus("operativo"), averiado: byStatus("averiado"), enMantenimiento: byStatus("en_mantenimiento"), porServicio },
      workOrders: { abiertas: abiertas.length, completadasMes, mttrHoras: Math.round(mttrHoras * 10) / 10, mtbfDias: Math.round(mtbfDias * 10) / 10, costeMedio },
      pm: { cumplimiento, alDia, proximo, vencido },
      requests: { abiertos },
    };
  });
}