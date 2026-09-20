import type { FastifyInstance } from "fastify";
import { eq, ne, and } from "drizzle-orm";
import { db } from "../db/client.ts";
import { calibrationInstruments, contracts, equipment, parts, pmSchedules, serviceRequests, workOrders } from "../db/schema.ts";
import { requireRole } from "../auth.ts";

const DAY = 24 * 3600 * 1000;

export async function alertRoutes(app: FastifyInstance) {
  app.get("/api/alerts", { preHandler: requireRole("admin", "tecnico", "enfermeria") }, async () => {
    const eqRows = db.select().from(equipment).all();
    const eqName = new Map(eqRows.map((e) => [e.id, e.name]));

    const today = Date.now();
    const pms = db.select().from(pmSchedules).all();
    const cals = db.select().from(calibrationInstruments).all();
    const avisos = db.select().from(serviceRequests).where(eq(serviceRequests.status, "abierto")).all();
    const ots = db
      .select()
      .from(workOrders)
      .where(and(ne(workOrders.status, "completada"), ne(workOrders.status, "cancelada")))
      .all();
    const partsRows = db.select().from(parts).all();
    const contractRows = db.select().from(contracts).all();

    const pmVencidos = pms
      .filter((p) => new Date(p.nextDue).getTime() < today)
      .map((p) => ({ id: p.id, name: `${eqName.get(p.equipmentId) ?? "Equipo"} · ${p.title}`, date: p.nextDue }));
    const pmProximos = pms
      .filter((p) => {
        const t = new Date(p.nextDue).getTime();
        return t >= today && t - today < 7 * DAY;
      })
      .map((p) => ({ id: p.id, name: `${eqName.get(p.equipmentId) ?? "Equipo"} · ${p.title}`, date: p.nextDue }));
    const calVencidos = cals
      .filter((c) => new Date(c.nextDue).getTime() < today)
      .map((c) => ({ id: c.id, name: c.name, date: c.nextDue }));
    const calProximos = cals
      .filter((c) => {
        const t = new Date(c.nextDue).getTime();
        return t >= today && t - today < 30 * DAY;
      })
      .map((c) => ({ id: c.id, name: c.name, date: c.nextDue }));
    const avisosAbiertos = avisos.map((r) => ({
      id: r.id,
      name: `${eqName.get(r.equipmentId) ?? "Equipo"} · ${r.description.slice(0, 60)}`,
      date: r.createdAt,
    }));
    const otAbiertas = ots.map((w) => ({
      id: w.id,
      name: `${eqName.get(w.equipmentId) ?? "Equipo"} · ${w.description.slice(0, 60)}`,
      date: w.createdAt,
    }));

    // Repuestos por debajo del mínimo de reposición
    const partsBajoMinimo = partsRows
      .filter((p) => p.stock <= p.minStock)
      .map((p) => ({
        id: p.id,
        name: `${p.name} (${p.stock}/${p.minStock} ${p.unit})`,
        date: null,
      }));

    // Garantías vencidas de equipos con fecha de garantía
    const garantiasVencidas = eqRows
      .filter((e) => e.warrantyUntil && new Date(e.warrantyUntil).getTime() < today)
      .map((e) => ({ id: e.id, name: `${e.name} · garantía finalizada`, date: e.warrantyUntil }));

    // Contratos que vencen en los próximos 60 días (o ya vencidos)
    const contratosProximos = contractRows
      .filter((c) => {
        if (!c.endDate) return false;
        const t = new Date(c.endDate).getTime();
        return t >= today && t - today < 60 * DAY;
      })
      .map((c) => ({ id: c.id, name: `${c.supplier} · ${c.type}`, date: c.endDate }));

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
        pmVencidos: pmVencidos.length,
        pmProximos: pmProximos.length,
        calVencidos: calVencidos.length,
        calProximos: calProximos.length,
        avisosAbiertos: avisosAbiertos.length,
        otAbiertas: otAbiertas.length,
        partsBajoMinimo: partsBajoMinimo.length,
        garantiasVencidas: garantiasVencidas.length,
        contratosProximos: contratosProximos.length,
      },
    };
  });
}