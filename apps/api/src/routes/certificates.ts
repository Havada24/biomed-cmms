import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import {
  certificates,
  equipment,
  calibrationEvents,
  calibrationInstruments,
  testResults,
} from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { getSmtpSettings, sendEmail } from "../lib/mailer.ts";
import { uploadsDir } from "./attachments.ts";

const MAX_SIZE = 10 * 1024 * 1024;

function fieldValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "value" in (v as object)) return String((v as { value: unknown }).value);
  return "";
}

/** Etiqueta del equipo/instrumento asociado a un certificado (para el libro). */
function entityOf(type: "verificacion" | "calibracion", refId: number): { entityName: string | null } | null {
  if (type === "verificacion") {
    const t = db.select().from(testResults).where(eq(testResults.id, refId)).get();
    if (!t) return null;
    const eqRow = db.select().from(equipment).where(eq(equipment.id, t.equipmentId)).get();
    return { entityName: eqRow ? `${eqRow.name} (${eqRow.inventoryNo ?? eqRow.serial})` : `Equipo #${t.equipmentId}` };
  }
  const ev = db.select().from(calibrationEvents).where(eq(calibrationEvents.id, refId)).get();
  if (!ev) return null;
  const inst = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, ev.instrumentId)).get();
  return { entityName: inst ? `${inst.name} (serie ${inst.serial})` : `Instrumento #${ev.instrumentId}` };
}

/** Centro al que pertenece la entidad referenciada por un certificado. */
function entityCenter(type: "verificacion" | "calibracion", refId: number): number | null {
  if (type === "verificacion") {
    const t = db.select({ equipmentId: testResults.equipmentId }).from(testResults).where(eq(testResults.id, refId)).get();
    if (!t) return null;
    return db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, t.equipmentId)).get()?.centerId ?? null;
  }
  const ev = db.select({ instrumentId: calibrationEvents.instrumentId }).from(calibrationEvents).where(eq(calibrationEvents.id, refId)).get();
  if (!ev) return null;
  return db.select({ centerId: calibrationInstruments.centerId }).from(calibrationInstruments).where(eq(calibrationInstruments.id, ev.instrumentId)).get()?.centerId ?? null;
}

/** Numeración de certificado por equipo: VER-{inv}-{año}-{NNN} / CAL-{serie}-{año}-{NNN}. */
function buildRefNo(type: "verificacion" | "calibracion", refId: number): string {
  const year = new Date().getFullYear();
  let code = "???";

  if (type === "verificacion") {
    const t = db.select().from(testResults).where(eq(testResults.id, refId)).get();
    if (t) {
      const eqRow = db.select().from(equipment).where(eq(equipment.id, t.equipmentId)).get();
      code = eqRow?.inventoryNo ?? eqRow?.serial ?? `E${t.equipmentId}`;
    }
  } else {
    const ev = db.select().from(calibrationEvents).where(eq(calibrationEvents.id, refId)).get();
    if (ev) {
      const inst = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, ev.instrumentId)).get();
      code = inst?.serial ?? `I${ev.instrumentId}`;
    }
  }

  // Secuencia: cuántos certificados del mismo equipo (misma entidad) existen ya
  const all = db.select().from(certificates).all();
  const sameEntity = all.filter((c) => {
    if (c.type !== type) return false;
    return entityOf(type, c.refId)?.entityName === entityOf(type, refId)?.entityName;
  }).length;

  const prefix = type === "verificacion" ? "VER" : "CAL";
  return `${prefix}-${code}-${year}-${String(sameEntity + 1).padStart(3, "0")}`;
}

const toPublic = (r: typeof certificates.$inferSelect) => ({ ...r, url: `/uploads/${r.storedName}` });

export async function certificateRoutes(app: FastifyInstance) {
  // Certificados generados de un tipo/referencia
  app.get("/api/certificates", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({ type: z.enum(["verificacion", "calibracion"]), refId: z.coerce.number().int() })
      .safeParse(req.query);
    if (!q.success) return [];
    const rows = db.select().from(certificates).where(eq(certificates.type, q.data.type)).all();
    return rows
      .filter((c) => c.refId === q.data.refId)
      .filter((c) => req.centerId == null || entityCenter(c.type, c.refId) === req.centerId)
      .map(toPublic).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  // Libro de certificados: listado completo paginado con la entidad asociada
  app.get("/api/certificates/book", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({
        type: z.enum(["verificacion", "calibracion"]).optional(),
        q: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);

    let rows = db.select().from(certificates).orderBy(desc(certificates.createdAt)).all();
    if (q.type) rows = rows.filter((c) => c.type === q.type);
    rows = rows.filter((c) => req.centerId == null || entityCenter(c.type, c.refId) === req.centerId);
    const withEntity = rows.map((c) => ({ ...toPublic(c), entityName: entityOf(c.type, c.refId)?.entityName ?? null }));
    const needle = q.q?.toLowerCase();
    const filtered = needle ? withEntity.filter((r) => (r.entityName ?? "").toLowerCase().includes(needle) || (r.refNo ?? "").toLowerCase().includes(needle) || r.signer.toLowerCase().includes(needle)) : withEntity;
    const total = filtered.length;
    const items = filtered.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  // Subir el PDF de certificado generado (multipart) + auditar
  app.post("/api/certificates", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const part = await req.file({ limits: { fileSize: MAX_SIZE, files: 1 } });
    if (!part) return reply.code(400).send({ error: "El archivo no se pudo leer" });
    const meta = z
      .object({
        type: z.enum(["verificacion", "calibracion"]),
        refId: z.coerce.number().int(),
        signer: z.string().min(2),
      })
      .safeParse({ type: fieldValue(part.fields.type), refId: fieldValue(part.fields.refId), signer: fieldValue(part.fields.signer) });
    if (!meta.success) return reply.code(400).send({ error: "Faltan type/refId/signer" });
    if (req.centerId != null && entityCenter(meta.data.type, meta.data.refId) !== req.centerId) {
      return reply.code(404).send({ error: "La entidad de referencia no pertenece a este centro" });
    }

    const storedName = `cert-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
    const buf = await part.toBuffer();
    if (buf.length === 0) return reply.code(400).send({ error: "PDF vacío" });
    await fs.promises.writeFile(path.join(uploadsDir, storedName), buf);

    const row = db
      .insert(certificates)
      .values({
        type: meta.data.type,
        refId: meta.data.refId,
        refNo: buildRefNo(meta.data.type, meta.data.refId),
        signer: meta.data.signer,
        storedName,
        originalName: part.filename.slice(0, 200),
        size: buf.length,
        createdAt: now(),
      })
      .returning()
      .get();

    audit(req.authUser!.name, "certificado_generado", meta.data.type, meta.data.refId, {
      signer: meta.data.signer,
      file: storedName,
      refNo: row.refNo,
    });
    return reply.code(201).send(toPublic(row));
  });

  app.delete("/api/certificates/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(certificates).where(eq(certificates.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Certificado no encontrado" });
    if (req.centerId != null && entityCenter(row.type, row.refId) !== req.centerId) return reply.code(404).send({ error: "Certificado no encontrado" });
    try {
      await fs.promises.unlink(path.join(uploadsDir, row.storedName));
    } catch {
      /* ignorar */
    }
    db.delete(certificates).where(eq(certificates.id, id)).run();
    audit(req.authUser!.name, "certificado_eliminado", row.type, row.refId);
    return { ok: true };
  });

  // Enviar el PDF del certificado por email (requiere SMTP configurado en Configuración)
  app.post("/api/certificates/:id/email", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ to: z.string().email() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Email destino inválido" });

    const row = db.select().from(certificates).where(eq(certificates.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Certificado no encontrado" });
    if (req.centerId != null && entityCenter(row.type, row.refId) !== req.centerId) return reply.code(404).send({ error: "Certificado no encontrado" });

    const smtp = await getSmtpSettings(req.centerId);
    if (!smtp.host) return reply.code(400).send({ error: "Configura primero un servidor SMTP (Configuración)" });

    const file = path.join(uploadsDir, row.storedName);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: "El PDF del certificado no existe en el servidor" });

    const tipo = row.type === "verificacion" ? "Verificación UNE-EN 62353" : "Calibración ISO/IEC 17025";
    try {
      await sendEmail(
        smtp,
        body.data.to,
        `[Biomed CMMS] Certificado ${row.refNo ?? row.id}`,
        `${tipo}\nReferencia: ${row.refNo ?? row.id}\nFirmado por: ${row.signer}\nFecha: ${row.createdAt.slice(0, 10)}\n\nEl documento oficial (PDF) se adjunta a este correo.`,
        [{ filename: `${row.refNo ?? `certificado-${row.id}`}.pdf`, path: file }]
      );
    } catch (err) {
      return reply.code(500).send({ error: `Error de envío: ${(err as Error).message}` });
    }
    audit(req.authUser!.name, "certificado_email", row.type, row.refId, { to: body.data.to, refNo: row.refNo });
    return { ok: true };
  });
}