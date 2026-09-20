import type { FastifyInstance } from "fastify";
import { eq, ne, and } from "drizzle-orm";
import { db } from "../db/client.ts";
import { calibrationInstruments, equipment, pmSchedules, serviceRequests, workOrders } from "../db/schema.ts";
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

    return {
      pmVencidos,
      pmProximos,
      calVencidos,
      calProximos,
      avisosAbiertos,
      otAbiertas,
      counts: {
        pmVencidos: pmVencidos.length,
        pmProximos: pmProximos.length,
        calVencidos: calVencidos.length,
        calProximos: calProximos.length,
        avisosAbiertos: avisosAbiertos.length,
        otAbiertas: otAbiertas.length,
      },
    };
  });
}