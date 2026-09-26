import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now, addDays } from "../db/client.ts";
import { calibrationInstruments, calibrationEvents } from "../db/schema.ts";
import { calibrationInstrumentInputSchema, calibrationRegisterSchema } from "@biomed/shared";
import { requireRole, requireCenter, scopeByCenter } from "../auth.ts";

function calState(nextDue: string): "al_dia" | "proximo" | "vencido" {
  const due = new Date(nextDue).getTime();
  const today = Date.now();
  if (due < today) return "vencido";
  if (due - today < 30 * 24 * 3600 * 1000) return "proximo";
  return "al_dia";
}

export async function calibrationRoutes(app: FastifyInstance) {
  // Listado de instrumentos con su estado de calibración
  app.get("/api/calibration", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const rows = db.select().from(calibrationInstruments).where(scopeByCenter(calibrationInstruments.centerId, req)).all();
    return rows
      .map((r) => ({ ...r, state: calState(r.nextDue) }))
      .sort((a, b) => a.nextDue.localeCompare(b.nextDue));
  });

  // Eventos de calibración de un instrumento
  app.get("/api/calibration/:id/events", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const inst = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, id)).get();
    if (!inst) return reply.code(404).send({ error: "Instrumento no encontrado" });
    if (req.centerId != null && inst.centerId !== req.centerId) return reply.code(404).send({ error: "Instrumento no encontrado" });
    const events = db.select().from(calibrationEvents).where(eq(calibrationEvents.instrumentId, id)).all();
    return {
      instrument: inst,
      events: events.sort((a, b) => b.calibratedAt.localeCompare(a.calibratedAt)),
      state: calState(inst.nextDue),
    };
  });

  // Alta de instrumento
  app.post("/api/calibration", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = calibrationInstrumentInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db
      .insert(calibrationInstruments)
      .values({ ...body.data, lastCalibrated: null, nextDue: addDays(now(), body.data.intervalDays), centerId: req.centerId!, createdAt: now() })
      .returning()
      .get();
    return reply.code(201).send(row);
  });

  // Edición de instrumento
  app.put("/api/calibration/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = calibrationInstrumentInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Instrumento no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Instrumento no encontrado" });
    const row = db.update(calibrationInstruments).set({ ...body.data }).where(eq(calibrationInstruments.id, id)).returning().get();
    return row;
  });

  // Registrar calibración: crea evento y actualiza fechas del instrumento
  app.post("/api/calibration/register", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = calibrationRegisterSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const inst = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, body.data.instrumentId)).get();
    if (!inst) return reply.code(404).send({ error: "Instrumento no encontrado" });
    if (req.centerId != null && inst.centerId !== req.centerId) return reply.code(404).send({ error: "Instrumento no encontrado" });

    const calibratedAt = new Date(body.data.calibratedAt).toISOString();
    const dueDate = addDays(calibratedAt, inst.intervalDays);

    const event = db
      .insert(calibrationEvents)
      .values({
        instrumentId: inst.id,
        calibratedAt,
        dueDate,
        certificateNo: body.data.certificateNo,
        result: body.data.result,
        accredited: body.data.accredited,
        labName: body.data.labName,
        accreditationNo: body.data.accreditationNo ?? null,
        uncertainty: body.data.uncertainty ?? null,
        traceability: body.data.traceability ?? null,
        notes: body.data.notes ?? null,
        operator: body.data.operator,
      })
      .returning()
      .get();

    db.update(calibrationInstruments)
      .set({ lastCalibrated: calibratedAt, nextDue: dueDate, certificateNo: body.data.certificateNo, accredited: body.data.accredited, certLab: body.data.labName })
      .where(eq(calibrationInstruments.id, inst.id))
      .run();

    return reply.code(201).send({ event, instrument: { ...inst, lastCalibrated: calibratedAt, nextDue: dueDate, certificateNo: body.data.certificateNo, accredited: body.data.accredited, certLab: body.data.labName, state: calState(dueDate) } });
  });

  app.delete("/api/calibration/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Instrumento no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Instrumento no encontrado" });
    db.delete(calibrationEvents).where(eq(calibrationEvents.instrumentId, id)).run();
    db.delete(calibrationInstruments).where(eq(calibrationInstruments.id, id)).run();
    return { ok: true };
  });
}