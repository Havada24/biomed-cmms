import { and, count, eq, ne, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { equipment, partUsages, parts, testResults, workOrders } from "../db/schema.ts";
import type { AnualRd1616, FiabilidadRow } from "@biomed/shared";

/**
 * Informe anual RD 1616/2009: cobertura de verificaciones de seguridad de
 * equipos electromédicos por servicio y global, para el año indicado.
 * El RD exige una verificación periódica del parque; este informe lo cuantifica.
 * La cobertura se calcula con un LEFT JOIN contra los equipos verificados en el
 * año (índice de test_results por equipo) en lugar de cargar el parque y todos
 * los tests en memoria.
 */
export function buildAnualRd1616(year: number, centerId?: number | null): AnualRd1616 {
  const yearStr = String(year);
  // Equipos con al menos una verificación en el año (subconsulta deduplicada)
  const verified = db
    .selectDistinct({ equipmentId: testResults.equipmentId })
    .from(testResults)
    .where(sql`strftime('%Y', ${testResults.testedAt}) = ${yearStr}`)
    .as("v");

  const rows = db
    .select({
      department: equipment.department,
      total: count(),
      verificados: sql<number>`count(v.equipment_id)`,
    })
    .from(equipment)
    .leftJoin(verified, eq(verified.equipmentId, equipment.id))
    .where(and(centerId == null ? undefined : eq(equipment.centerId, centerId), ne(equipment.status, "baja")))
    .groupBy(equipment.department)
    .orderBy(equipment.department)
    .all();

  const porServicio = rows.map((r) => ({
    department: r.department,
    total: r.total,
    verificados: r.verificados,
    pendientes: r.total - r.verificados,
    pct: r.total === 0 ? 0 : Math.round((r.verificados / r.total) * 1000) / 10,
  }));

  const total = porServicio.reduce((s, r) => s + r.total, 0);
  const verificados = porServicio.reduce((s, r) => s + r.verificados, 0);
  return {
    year,
    porServicio,
    totales: { total, verificados, pendientes: total - verificados, pct: total === 0 ? 0 : Math.round((verificados / total) * 1000) / 10 },
  };
}

/**
 * Fiabilidad por clase de riesgo: equipos, averías, horas de mantenimiento,
 * MTBF (días) y MTTR (horas) desglosados por clase (alto/medio/bajo).
 * Justifica decisiones de renovación y análisis técnico-económico.
 * OTs y consumos se agregan en SQL (JOIN + GROUP BY por clase de riesgo).
 */
export function buildFiabilidad(centerId?: number | null): FiabilidadRow[] {
  const scope = centerId == null ? undefined : eq(equipment.centerId, centerId);
  const alive = ne(equipment.status, "baja");

  const eqRows = db
    .select({ riskClass: equipment.riskClass, n: count() })
    .from(equipment)
    .where(and(scope, alive))
    .groupBy(equipment.riskClass)
    .all();

  const woRows = db
    .select({
      riskClass: equipment.riskClass,
      averias: sql<number>`sum(CASE WHEN ${workOrders.type} = 'correctiva' THEN 1 ELSE 0 END)`,
      horas: sql<number>`coalesce(sum(coalesce(${workOrders.hours}, 0)), 0)`,
    })
    .from(workOrders)
    .innerJoin(equipment, eq(workOrders.equipmentId, equipment.id))
    .where(and(scope, alive))
    .groupBy(equipment.riskClass)
    .all();

  const usageRows = db
    .select({
      riskClass: equipment.riskClass,
      costeRepuestos: sql<number>`coalesce(sum(coalesce(${parts.unitCost}, 0) * ${partUsages.qty}), 0)`,
    })
    .from(partUsages)
    .innerJoin(parts, eq(partUsages.partId, parts.id))
    .innerJoin(equipment, eq(partUsages.equipmentId, equipment.id))
    .where(and(scope, alive))
    .groupBy(equipment.riskClass)
    .all();

  const byClass = <T extends { riskClass: string | null }>(rows: T[]) => new Map(rows.map((r) => [r.riskClass, r]));
  const eqBy = byClass(eqRows);
  const woBy = byClass(woRows);
  const usBy = byClass(usageRows);

  const classes = ["alto", "medio", "bajo"] as const;
  return classes.map((riskClass) => {
    const equipos = eqBy.get(riskClass)?.n ?? 0;
    const averias = woBy.get(riskClass)?.averias ?? 0;
    const horas = woBy.get(riskClass)?.horas ?? 0;
    const costeRepuestos = usBy.get(riskClass)?.costeRepuestos ?? 0;

    // MTBF: días entre averías (tiempo en servicio / nº averías)
    const mtbf = averias > 0 ? Math.round((365 / Math.max(1, averias)) * 10) / 10 : null;
    // MTTR: horas medias por avería
    const mttr = averias > 0 ? Math.round((horas / averias) * 10) / 10 : null;
    // Tasa de averías por equipo y año
    const tasaAverias = equipos > 0 ? Math.round((averias / equipos) * 100) / 100 : 0;

    return {
      riskClass,
      equipos,
      averias,
      otsCorrectivas: averias,
      horasMantenimiento: Math.round(horas * 10) / 10,
      mtbfDias: mtbf,
      mttrHoras: mttr,
      tasaAverias,
      costeRepuestos,
    };
  });
}