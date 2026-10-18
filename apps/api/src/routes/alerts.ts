import type { FastifyInstance } from "fastify";
import { and, asc, count, desc, eq, gte, lt, lte, ne, sql } from "drizzle-orm";
import { db, addDays, now } from "../db/client.ts";
import { calibrationInstruments, contracts, equipment, parts, pmSchedules, serviceRequests, workOrders } from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

/**
 * Límite de elementos por sección: el panel pinta los primeros N y los
 * contadores (`counts`) son SIEMPRE el total exacto vía COUNT(*) en SQL.
 * Antes cargábamos tablas enteras (equipos, planes, contratos…) y filtrábamos
 * en JS: con 19.000+ filas eso dominaba el coste de la petición.
 */
const LIST_LIMIT = 50;

/** Condición de aislamiento por centro (superadmin sin X-Centro ve todo). */
function centerCond(column: SQLiteColumn, centerId: number | null | undefined) {
  return centerId == null ? undefined : eq(column, centerId);
}

export async function alertRoutes(app: FastifyInstance) {
  app.get("/api/alerts", { preHandler: requireRole("admin", "tecnico", "enfermeria") }, async (req) => {
    const centerId = req.centerId;
    const today = now();
    const in7 = addDays(today, 7);
    const in30 = addDays(today, 30);
    const in60 = addDays(today, 60);

    // ── Preventivos (PM) ──────────────────────────────────────────────
    const pmVencidosWhere = and(lt(pmSchedules.nextDue, today), centerCond(pmSchedules.centerId, centerId));
    const pmProximosWhere = and(gte(pmSchedules.nextDue, today), lt(pmSchedules.nextDue, in7), centerCond(pmSchedules.centerId, centerId));
    const pmName = sql<string>`coalesce(${equipment.name}, 'Equipo') || ' · ' || ${pmSchedules.title}`;
    const pmList = (where: typeof pmVencidosWhere) =>
      db
        .select({ id: pmSchedules.id, name: pmName, date: pmSchedules.nextDue })
        .from(pmSchedules)
        .leftJoin(equipment, eq(pmSchedules.equipmentId, equipment.id))
        .where(where)
        .orderBy(asc(pmSchedules.nextDue))
        .limit(LIST_LIMIT)
        .all();
    const pmCount = (where: typeof pmVencidosWhere) => db.select({ n: count() }).from(pmSchedules).where(where).get()?.n ?? 0;
    const pmVencidos = pmList(pmVencidosWhere);
    const pmProximos = pmList(pmProximosWhere);

    // ── Calibraciones (instrumentos) ──────────────────────────────────
    const calVencidosWhere = and(lt(calibrationInstruments.nextDue, today), centerCond(calibrationInstruments.centerId, centerId));
    const calProximosWhere = and(gte(calibrationInstruments.nextDue, today), lt(calibrationInstruments.nextDue, in30), centerCond(calibrationInstruments.centerId, centerId));
    const calList = (where: typeof calVencidosWhere) =>
      db
        .select({ id: calibrationInstruments.id, name: calibrationInstruments.name, date: calibrationInstruments.nextDue })
        .from(calibrationInstruments)
        .where(where)
        .orderBy(asc(calibrationInstruments.nextDue))
        .limit(LIST_LIMIT)
        .all();
    const calCount = (where: typeof calVencidosWhere) => db.select({ n: count() }).from(calibrationInstruments).where(where).get()?.n ?? 0;
    const calVencidos = calList(calVencidosWhere);
    const calProximos = calList(calProximosWhere);

    // ── Avisos abiertos y OTs en curso ────────────────────────────────
    const avisosWhere = and(eq(serviceRequests.status, "abierto"), centerCond(serviceRequests.centerId, centerId));
    const avisosAbiertos = db
      .select({
        id: serviceRequests.id,
        name: sql<string>`coalesce(${equipment.name}, 'Equipo') || ' · ' || substr(${serviceRequests.description}, 1, 60)`,
        date: serviceRequests.createdAt,
      })
      .from(serviceRequests)
      .leftJoin(equipment, eq(serviceRequests.equipmentId, equipment.id))
      .where(avisosWhere)
      .orderBy(desc(serviceRequests.createdAt))
      .limit(LIST_LIMIT)
      .all();
    const avisosCount = db.select({ n: count() }).from(serviceRequests).where(avisosWhere).get()?.n ?? 0;

    const otWhere = and(
      ne(workOrders.status, "completada"),
      ne(workOrders.status, "cancelada"),
      centerCond(workOrders.centerId, centerId)
    );
    const otAbiertas = db
      .select({
        id: workOrders.id,
        name: sql<string>`coalesce(${equipment.name}, 'Equipo') || ' · ' || substr(${workOrders.description}, 1, 60)`,
        date: workOrders.createdAt,
      })
      .from(workOrders)
      .leftJoin(equipment, eq(workOrders.equipmentId, equipment.id))
      .where(otWhere)
      .orderBy(desc(workOrders.createdAt))
      .limit(LIST_LIMIT)
      .all();
    const otsCount = db.select({ n: count() }).from(workOrders).where(otWhere).get()?.n ?? 0;

    // ── Repuestos por debajo del mínimo de reposición ─────────────────
    const partsWhere = and(lte(parts.stock, parts.minStock), centerCond(parts.centerId, centerId));
    const partsBajoMinimo = db
      .select({
        id: parts.id,
        name: sql<string>`${parts.name} || ' (' || ${parts.stock} || '/' || ${parts.minStock} || ' ' || ${parts.unit} || ')'`,
        date: sql<string | null>`null`,
      })
      .from(parts)
      .where(partsWhere)
      .orderBy(asc(parts.name))
      .limit(LIST_LIMIT)
      .all();
    const partsCount = db.select({ n: count() }).from(parts).where(partsWhere).get()?.n ?? 0;

    // ── Garantías vencidas de equipos con fecha de garantía ───────────
    const warrantyWhere = and(sql`${equipment.warrantyUntil} IS NOT NULL`, lt(equipment.warrantyUntil, today), centerCond(equipment.centerId, centerId));
    const garantiasVencidas = db
      .select({ id: equipment.id, name: equipment.name, date: equipment.warrantyUntil })
      .from(equipment)
      .where(warrantyWhere)
      .orderBy(asc(equipment.warrantyUntil))
      .limit(LIST_LIMIT)
      .all()
      .map((e) => ({ id: e.id, name: `${e.name} · garantía finalizada`, date: e.date }));
    const garantiasCount = db.select({ n: count() }).from(equipment).where(warrantyWhere).get()?.n ?? 0;

    // ── Contratos que vencen en los próximos 60 días ──────────────────
    const contractsWhere = and(
      sql`${contracts.endDate} IS NOT NULL`,
      gte(contracts.endDate, today),
      lt(contracts.endDate, in60),
      centerCond(contracts.centerId, centerId)
    );
    const contratosProximos = db
      .select({
        id: contracts.id,
        name: sql<string>`${contracts.supplier} || ' · ' || ${contracts.type}`,
        date: contracts.endDate,
      })
      .from(contracts)
      .where(contractsWhere)
      .orderBy(asc(contracts.endDate))
      .limit(LIST_LIMIT)
      .all();
    const contratosCount = db.select({ n: count() }).from(contracts).where(contractsWhere).get()?.n ?? 0;

    return {
      pmVencidos,
      pmProximos,
      calVencidos,
      calProximos,
      avisosAbiertos,
      otAbiertas,
      partsBajoMinimo,
      garantiasVencidas,
      contratosProximos,
      counts: {
        pmVencidos: pmCount(pmVencidosWhere),
        pmProximos: pmCount(pmProximosWhere),
        calVencidos: calCount(calVencidosWhere),
        calProximos: calCount(calProximosWhere),
        avisosAbiertos: avisosCount,
        otAbiertas: otsCount,
        partsBajoMinimo: partsCount,
        garantiasVencidas: garantiasCount,
        contratosProximos: contratosCount,
      },
    };
  });
}
