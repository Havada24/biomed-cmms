import { eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { equipment, partUsages, parts, testResults, workOrders } from "../db/schema.ts";
import type { AnualRd1616, FiabilidadRow } from "@biomed/shared";

/**
 * Informe anual RD 1616/2009: cobertura de verificaciones de seguridad de
 * equipos electromédicos por servicio y global, para el año indicado.
 * El RD exige una verificación periódica del parque; este informe lo cuantifica.
 */
export function buildAnualRd1616(year: number, centerId?: number | null): AnualRd1616 {
  const eqs = db
    .select()
    .from(equipment)
    .where(centerId == null ? undefined : eq(equipment.centerId, centerId))
    .all()
    .filter((e) => e.status !== "baja");
  const verif = db
    .select({ equipmentId: testResults.equipmentId, testedAt: testResults.testedAt })
    .from(testResults)
    .all()
    .filter((t) => new Date(t.testedAt).getFullYear() === year);

  const verifiedIds = new Set(verif.map((t) => t.equipmentId));
  const servicios: string[] = [...new Set(eqs.map((e) => e.department))].sort();

  const porServicio = servicios.map((department) => {
    const delServicio = eqs.filter((e) => e.department === department);
    const total = delServicio.length;
    const verificados = delServicio.filter((e) => verifiedIds.has(e.id)).length;
    return { department, total, verificados, pendientes: total - verificados, pct: total === 0 ? 0 : Math.round((verificados / total) * 1000) / 10 };
  });

  const total = eqs.length;
  const verificados = eqs.filter((e) => verifiedIds.has(e.id)).length;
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
 */
export function buildFiabilidad(centerId?: number | null): FiabilidadRow[] {
  const eqs = db
    .select()
    .from(equipment)
    .where(centerId == null ? undefined : eq(equipment.centerId, centerId))
    .all()
    .filter((e) => e.status !== "baja");
  const wos = db
    .select()
    .from(workOrders)
    .where(centerId == null ? undefined : eq(workOrders.centerId, centerId))
    .all();
  const usages = db
    .select({ partId: partUsages.partId, equipmentId: partUsages.equipmentId, qty: partUsages.qty, unitCost: parts.unitCost })
    .from(partUsages)
    .leftJoin(parts, eq(partUsages.partId, parts.id))
    .all();

  const classes = ["alto", "medio", "bajo"] as const;
  return classes.map((riskClass) => {
    const delClase = eqs.filter((e) => e.riskClass === riskClass);
    const ids = new Set(delClase.map((e) => e.id));
    const otsClase = wos.filter((w) => ids.has(w.equipmentId));
    const averias = otsClase.filter((w) => w.type === "correctiva");
    const horas = otsClase.reduce((s, w) => s + (w.hours ?? 0), 0);
    const costeRepuestos = usages
      .filter((u) => u.equipmentId && ids.has(u.equipmentId))
      .reduce((s, u) => s + (u.unitCost ?? 0) * u.qty, 0);

    // MTBF: días entre averías (tiempo en servicio / nº averías)
    const mtbf = averias.length > 0 ? Math.round((365 / Math.max(1, averias.length)) * 10) / 10 : null;
    // MTTR: horas medias por avería
    const mttr = averias.length > 0 ? Math.round((horas / averias.length) * 10) / 10 : null;
    // Tasa de averías por equipo y año
    const tasaAverias = delClase.length > 0 ? Math.round((averias.length / delClase.length) * 100) / 100 : 0;

    return {
      riskClass,
      equipos: delClase.length,
      averias: averias.length,
      otsCorrectivas: averias.length,
      horasMantenimiento: Math.round(horas * 10) / 10,
      mtbfDias: mtbf,
      mttrHoras: mttr,
      tasaAverias,
      costeRepuestos,
    };
  });
}