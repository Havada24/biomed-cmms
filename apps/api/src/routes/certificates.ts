import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { and, count, desc, eq, sql } from "drizzle-orm";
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

  // Secuencia: cuántos certificados de la MISMA entidad (equipo o instrumento)
  // existen ya. El recuento se hace con COUNT(*) + JOIN en SQL: antes cargábamos
  // la tabla entera de certificados y llamábamos a entityOf() dos veces por fila.
  let sameEntity = 0;

  if (type === "verificacion") {
    const t = db.select({ equipmentId: testResults.equipmentId }).from(testResults).where(eq(testResults.id, refId)).get();
    if (t) {
      const eqRow = db.select().from(equipment).where(eq(equipment.id, t.equipmentId)).get();
      code = eqRow?.inventoryNo ?? eqRow?.serial ?? `E${t.equipmentId}`;
      sameEntity =
        db
          .select({ n: count() })
          .from(certificates)
          .innerJoin(testResults, eq(certificates.refId, testResults.id))
          .where(and(eq(certificates.type, "verificacion"), eq(testResults.equipmentId, t.equipmentId)))
          .get()?.n ?? 0;
    }
  } else {
    const ev = db.select({ instrumentId: calibrationEvents.instrumentId }).from(calibrationEvents).where(eq(calibrationEvents.id, refId)).get();
    if (ev) {
      const inst = db.select().from(calibrationInstruments).where(eq(calibrationInstruments.id, ev.instrumentId)).get();
      code = inst?.serial ?? `I${ev.instrumentId}`;
      sameEntity =
        db
          .select({ n: count() })
          .from(certificates)
          .innerJoin(calibrationEvents, eq(certificates.refId, calibrationEvents.id))
          .where(and(eq(certificates.type, "calibracion"), eq(calibrationEvents.instrumentId, ev.instrumentId)))
          .get()?.n ?? 0;
    }
  }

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
    // Filtro en SQL (idx_certificates_type_ref): solo se resuelve el centro de
    // las pocas filas del mismo equipo/instrumento, no de toda la tabla.
    const rows = db
      .select()
      .from(certificates)
      .where(and(eq(certificates.type, q.data.type), eq(certificates.refId, q.data.refId)))
      .all();
    return rows
      .filter((c) => c.refId === q.data.refId)
      .filter((c) => req.centerId == null || entityCenter(c.type, c.refId) === req.centerId)
      .map(toPublic).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  // Libro de certificados: listado paginado con la entidad asociada.
  // JOINs, filtros, búsqueda y paginación en SQL: antes cargábamos la tabla
  // entera, resolvíamos la entidad con N+1 consultas y paginábamos en memoria.
  app.get("/api/certificates/book", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const q = z
      .object({
        type: z.enum(["verificacion", "calibracion"]).optional(),
        q: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);

    // Entidad referenciada por cada certificado (equipo o instrumento)
    const entityNameExpr = sql<string>`CASE
      WHEN ${certificates.type} = 'verificacion'
        THEN CASE WHEN ${equipment.name} IS NULL THEN 'Equipo #' || ${certificates.refId}
                  ELSE ${equipment.name} || ' (' || coalesce(${equipment.inventoryNo}, ${equipment.serial}) || ')' END
      ELSE CASE WHEN ${calibrationInstruments.name} IS NULL THEN 'Instrumento #' || ${certificates.refId}
                ELSE ${calibrationInstruments.name} || ' (serie ' || ${calibrationInstruments.serial} || ')' END
    END`;

    const conds = [
      // Aislamiento entre centros: el centro del certificado es el de su entidad
      req.centerId == null ? undefined : sql`coalesce(${equipment.centerId}, ${calibrationInstruments.centerId}) = ${req.centerId}`,
      q.type ? eq(certificates.type, q.type) : undefined,
    ];

    // Búsqueda por entidad / nº de referencia / firmante (comodines escapados)
    if (q.q) {
      const p = `%${q.q.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conds.push(
        sql`(lower(${entityNameExpr}) LIKE ${p} ESCAPE '\\' OR lower(${certificates.refNo}) LIKE ${p} ESCAPE '\\' OR lower(${certificates.signer}) LIKE ${p} ESCAPE '\\')`
      );
    }

    // Los JOINs se repiten en el COUNT (SQLite no permite referir el mismo
    // conjunto sin duplicar la consulta).
    const total =
      db
        .select({ n: count() })
        .from(certificates)
        .leftJoin(testResults, and(eq(certificates.type, "verificacion"), eq(certificates.refId, testResults.id)))
        .leftJoin(equipment, eq(testResults.equipmentId, equipment.id))
        .leftJoin(calibrationEvents, and(eq(certificates.type, "calibracion"), eq(certificates.refId, calibrationEvents.id)))
        .leftJoin(calibrationInstruments, eq(calibrationEvents.instrumentId, calibrationInstruments.id))
        .where(and(...conds))
        .get()?.n ?? 0;

    const rows = db
      .select({ row: certificates, entityName: entityNameExpr })
      .from(certificates)
      .leftJoin(testResults, and(eq(certificates.type, "verificacion"), eq(certificates.refId, testResults.id)))
      .leftJoin(equipment, eq(testResults.equipmentId, equipment.id))
      .leftJoin(calibrationEvents, and(eq(certificates.type, "calibracion"), eq(certificates.refId, calibrationEvents.id)))
      .leftJoin(calibrationInstruments, eq(calibrationEvents.instrumentId, calibrationInstruments.id))
      .where(and(...conds))
      .orderBy(desc(certificates.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();

    return { items: rows.map((r) => ({ ...toPublic(r.row), entityName: r.entityName })), total, page: q.page, pageSize: q.pageSize };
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