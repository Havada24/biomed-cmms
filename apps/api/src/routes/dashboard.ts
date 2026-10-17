import type { FastifyInstance } from "fastify";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { requireAuth } from "../auth.ts";

/**
 * Dashboard de indicadores.
 *
 * Todos los cálculos se resuelven con agregados SQL. La versión anterior
 * cargaba las tablas enteras (`.all()`) y agregaba en JavaScript: eso
 * degradaba linealmente con el volumen — con ~12.000 avisos cada petición
 * consumía ~45 ms de CPU y, como better-sqlite3 es síncrono (bloquea el
 * único hilo de Node), bastaban unos pocos usuarios con el dashboard abierto
 * para que la latencia de TODA la API se disparara. Ver docs/RENDIMIENTO.md.
 */
export async function dashboardRoutes(app: FastifyInstance) {
  app.get("/api/dashboard", { preHandler: requireAuth }, async (req) => {
    const scope = req.centerId == null ? undefined : req.centerId;
    // Filtro por centro opcional; sql.raw recibe literales controlados, nunca
    // entrada del usuario.
    const c = (col: string) => (scope == null ? sql`` : sql` AND ${sql.raw(col)} = ${scope}`);
    const q = <T>(query: SQL) => db.all<T>(query);

    // ── Equipos activos (excluye bajas) por servicio y estado ──
    // Devuelve pocas filas (servicios × estados), no el inventario completo.
    const eqRows = q<{ department: string; status: string; n: number }>(sql`
      SELECT department, status, count(*) AS n
      FROM equipment
      WHERE status != 'baja'${c("center_id")}
      GROUP BY department, status`);
    const byStatus: Record<string, number> = {};
    const porServicio: Record<string, number> = {};
    let totalActivos = 0;
    for (const r of eqRows) {
      totalActivos += r.n;
      byStatus[r.status] = (byStatus[r.status] ?? 0) + r.n;
      porServicio[r.department] = (porServicio[r.department] ?? 0) + r.n;
    }

    // ── Órdenes de trabajo: abiertas, cierres del mes, MTTR y coste medio ──
    const hoy = new Date();
    const mesInicio = new Date(hoy.getFullYear(), hoy.getMonth(), 1).toISOString();
    const mesFin = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1).toISOString();
    const wo = q<{
      abiertas: number | null;
      completadasMes: number | null;
      mttr: number | null;
      coste: number | null;
    }>(sql`
      SELECT
        SUM(CASE WHEN status NOT IN ('completada', 'cancelada') THEN 1 ELSE 0 END) AS abiertas,
        SUM(CASE WHEN closed_at >= ${mesInicio} AND closed_at < ${mesFin} THEN 1 ELSE 0 END) AS completadasMes,
        AVG(CASE WHEN closed_at IS NOT NULL THEN hours END) AS mttr,
        AVG(CASE WHEN closed_at IS NOT NULL THEN cost END) AS coste
      FROM work_orders
      WHERE 1 = 1${c("center_id")}`)[0];

    // MTBF: media de días entre cierres consecutivos de correctivas (media de
    // intervalos = (t_n - t_1) / (n - 1), igual que la versión anterior).
    const mtbf = q<{ dias: number | null }>(sql`
      WITH cerradas AS (
        SELECT closed_at, LAG(closed_at) OVER (ORDER BY closed_at) AS prev
        FROM work_orders
        WHERE type = 'correctiva' AND closed_at IS NOT NULL${c("center_id")}
      )
      SELECT AVG(julianday(closed_at) - julianday(prev)) AS dias
      FROM cerradas
      WHERE prev IS NOT NULL`)[0];

    // ── Preventivo: vencido, próximo (7 días) y cumplimiento ──
    const ahoraIso = new Date().toISOString();
    const horizonteIso = new Date(Date.now() + 7 * 86400000).toISOString();
    const pm = q<{ vencido: number | null; proximo: number | null; total: number }>(sql`
      SELECT
        SUM(CASE WHEN next_due < ${ahoraIso} THEN 1 ELSE 0 END) AS vencido,
        SUM(CASE WHEN next_due >= ${ahoraIso} AND next_due < ${horizonteIso} THEN 1 ELSE 0 END) AS proximo,
        count(*) AS total
      FROM pm_schedules
      WHERE 1 = 1${c("center_id")}`)[0];

    // ── Avisos abiertos ──
    const avisos = q<{ abiertos: number | null }>(sql`
      SELECT SUM(CASE WHEN status = 'abierto' THEN 1 ELSE 0 END) AS abiertos
      FROM service_requests
      WHERE 1 = 1${c("center_id")}`)[0];

    const vencido = pm.vencido ?? 0;
    const proximo = pm.proximo ?? 0;
    const alDia = pm.total - vencido - proximo;
    const cumplimiento = pm.total ? Math.round(((alDia + proximo) / pm.total) * 100) : 0;

    return {
      equipment: {
        total: totalActivos,
        operativo: byStatus.operativo ?? 0,
        averiado: byStatus.averiado ?? 0,
        enMantenimiento: byStatus.en_mantenimiento ?? 0,
        porServicio,
      },
      workOrders: {
        abiertas: wo.abiertas ?? 0,
        completadasMes: wo.completadasMes ?? 0,
        mttrHoras: Math.round((wo.mttr ?? 0) * 10) / 10,
        mtbfDias: Math.round((mtbf.dias ?? 0) * 10) / 10,
        costeMedio: Math.round((wo.coste ?? 0) * 100) / 100,
      },
      pm: { cumplimiento, alDia, proximo, vencido },
      requests: { abiertos: avisos.abiertos ?? 0 },
    };
  });
}
