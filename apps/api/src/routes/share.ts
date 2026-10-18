import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { calibrationEvents, calibrationInstruments, certificates, equipment, shareLinks, testResults } from "../db/schema.ts";
import { requireRole, requireCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { uploadsDir } from "./attachments.ts";
import { buildAnualRd1616 } from "../lib/rd1616.ts";

const DAY = 24 * 3600 * 1000;
const tokenParams = z.object({ token: z.string().min(10) });

// API pública de auditoría: acotada por token, pero también limitada por IP
const publicLimit = { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } } as const;

/** Fila del enlace (con su centro) si el token existe y no ha caducado. */
function tokenRow(token: string): { id: number; centerId: number; expiresAt: string } | null {
  const row = db.select().from(shareLinks).where(eq(shareLinks.token, token)).get();
  if (!row || new Date(row.expiresAt).getTime() <= Date.now()) return null;
  return { id: row.id, centerId: row.centerId, expiresAt: row.expiresAt };
}

/** ¿El certificado pertenece al centro indicado? (vía entidad del certificado). */
function certInCenter(certId: number, centerId: number): boolean {
  const cert = db.select().from(certificates).where(eq(certificates.id, certId)).get();
  if (!cert) return false;
  if (cert.type === "calibracion") {
    const ev = db.select().from(calibrationEvents).where(eq(calibrationEvents.id, cert.refId)).get();
    if (!ev) return false;
    const inst = db.select({ centerId: calibrationInstruments.centerId }).from(calibrationInstruments).where(eq(calibrationInstruments.id, ev.instrumentId)).get();
    return (inst?.centerId ?? null) === centerId;
  }
  const t = db.select().from(testResults).where(eq(testResults.id, cert.refId)).get();
  if (!t) return false;
  const eqRow = db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, t.equipmentId)).get();
  return (eqRow?.centerId ?? null) === centerId;
}

/**
 * Enlaces de auditoría externa (solo lectura): el administrador genera un token
 * temporal; con él, un auditor puede ver el parque, el informe anual RD 1616/2009
 * y el libro de certificados sin cuenta de usuario (ISO 9001 · auditoría externa).
 */
export async function shareRoutes(app: FastifyInstance) {
  // ── Administración de enlaces (admin) ──────────────────────────
  // Acotado en SQL: la lista nunca materializa más de 200 enlaces.
  app.get("/api/share-links", { preHandler: requireRole("admin") }, async (req) => {
    const base = db.select().from(shareLinks);
    const rows =
      req.centerId == null
        ? base.orderBy(desc(shareLinks.createdAt)).limit(200).all()
        : base.where(eq(shareLinks.centerId, req.centerId)).orderBy(desc(shareLinks.createdAt)).limit(200).all();
    return rows.map((r) => ({ ...r, expirado: new Date(r.expiresAt).getTime() <= Date.now() }));
  });

  app.post("/api/share-links", { preHandler: requireRole("admin") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = z
      .object({ days: z.number().int().min(1).max(365).default(30), label: z.string().max(120).optional() })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Duración inválida (1-365 días)" });
    const token = randomBytes(18).toString("hex");
    const expiresAt = new Date(Date.now() + body.data.days * DAY).toISOString();
    const row = db
      .insert(shareLinks)
      .values({ token, label: body.data.label ?? null, expiresAt, createdAt: new Date().toISOString(), createdBy: req.authUser!.name, centerId: req.centerId! })
      .returning()
      .get();
    audit(req.authUser!.name, "enlace_auditoria_creado", "system", row.id, { dias: body.data.days });
    return reply.code(201).send(row);
  });

  app.post("/api/share-links/:id/revoke", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(shareLinks).where(eq(shareLinks.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Enlace no encontrado" });
    if (req.centerId != null && row.centerId !== req.centerId) return reply.code(404).send({ error: "Enlace no encontrado" });
    // Revocación real: se caduca el token de inmediato
    db.update(shareLinks).set({ expiresAt: new Date(Date.now() - 1000).toISOString() }).where(eq(shareLinks.id, id)).run();
    audit(req.authUser!.name, "enlace_auditoria_revocado", "system", id, {});
    return { ok: true };
  });

  // ── API pública de solo lectura (validada por token) ───────────
  app.get("/api/share/:token/resumen", publicLimit, async (req, reply) => {
    const p = tokenParams.parse(req.params);
    const link = tokenRow(p.token);
    if (!link) return reply.code(401).send({ error: "Enlace de auditoría no válido o caducado" });

    // Resumen agregado en SQL (GROUP BY) en lugar de cargar todo el parque en memoria.
    const byStatus = db
      .select({ status: equipment.status, n: sql<number>`count(*)` })
      .from(equipment)
      .where(and(eq(equipment.centerId, link.centerId), ne(equipment.status, "baja")))
      .groupBy(equipment.status)
      .all();
    const byDept = db
      .select({ department: equipment.department, n: sql<number>`count(*)` })
      .from(equipment)
      .where(and(eq(equipment.centerId, link.centerId), ne(equipment.status, "baja")))
      .groupBy(equipment.department)
      .all();

    const total = byStatus.reduce((a, r) => a + r.n, 0);
    const countOf = (s: string) => byStatus.find((r) => r.status === s)?.n ?? 0;
    const porServicio: Record<string, number> = {};
    for (const r of byDept) porServicio[r.department] = r.n;

    return {
      equipment: {
        total,
        operativo: countOf("operativo"),
        averiado: countOf("averiado"),
        enMantenimiento: countOf("en_mantenimiento"),
        porServicio,
      },
      actualizado: new Date().toISOString(),
    };
  });

  app.get("/api/share/:token/equipment", publicLimit, async (req, reply) => {
    const p = tokenParams.parse(req.params);
    const link = tokenRow(p.token);
    if (!link) return reply.code(401).send({ error: "Enlace de auditoría no válido o caducado" });
    const q = z
      .object({ q: z.string().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50) })
      .parse(req.query);

    // Búsqueda + paginación en SQL (LIKE escapado + LIMIT/OFFSET + count(*)).
    const conds = [eq(equipment.centerId, link.centerId), ne(equipment.status, "baja")];
    if (q.q) {
      const p = `%${q.q.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conds.push(
        sql`(lower(${equipment.name}) LIKE ${p} ESCAPE '\\' OR lower(${equipment.inventoryNo}) LIKE ${p} ESCAPE '\\' OR lower(${equipment.department}) LIKE ${p} ESCAPE '\\')`
      );
    }
    const scope = and(...conds);
    const total =
      db.select({ n: sql<number>`count(*)` }).from(equipment).where(scope).get()?.n ?? 0;
    const items = db
      .select()
      .from(equipment)
      .where(scope)
      .orderBy(equipment.department, equipment.name)
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.get("/api/share/:token/anual", publicLimit, async (req, reply) => {
    const p = tokenParams.parse(req.params);
    const link = tokenRow(p.token);
    if (!link) return reply.code(401).send({ error: "Enlace de auditoría no válido o caducado" });
    return buildAnualRd1616(new Date().getFullYear(), link.centerId);
  });

  app.get("/api/share/:token/certificados", publicLimit, async (req, reply) => {
    const p = tokenParams.parse(req.params);
    const link = tokenRow(p.token);
    if (!link) return reply.code(401).send({ error: "Enlace de auditoría no válido o caducado" });
    const q = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);

    // Libro de certificados con JOINs + centro + paginación en SQL (antes:
    // cargaba todos los certificados y hacía N+1 consultas por fila para
    // comprobar el centro y el nombre de la entidad).
    const entityNameExpr = sql<string>`CASE
      WHEN ${certificates.type} = 'verificacion'
        THEN CASE WHEN ${equipment.name} IS NULL THEN 'Equipo #' || ${certificates.refId}
                  ELSE ${equipment.name} || ' (' || coalesce(${equipment.inventoryNo}, ${equipment.serial}) || ')' END
      ELSE NULL
    END`;

    const conds = [sql`coalesce(${equipment.centerId}, ${calibrationInstruments.centerId}) = ${link.centerId}`];

    const total =
      db
        .select({ n: sql<number>`count(*)` })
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

    const items = rows.map((r) => ({
      id: r.row.id,
      type: r.row.type,
      refNo: r.row.refNo,
      signer: r.row.signer,
      createdAt: r.row.createdAt,
      storedName: r.row.storedName,
      entityName: r.entityName,
    }));
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  // Descarga del PDF del certificado con el token (los /uploads exigen sesión)
  app.get("/api/share/:token/file/:storedName", publicLimit, async (req, reply) => {
    const p = tokenParams.parse(req.params);
    const link = tokenRow(p.token);
    if (!link) return reply.code(401).send({ error: "Enlace de auditoría no válido o caducado" });
    const { storedName } = z.object({ storedName: z.string().min(3) }).parse(req.params);
    if (storedName.includes("..") || storedName.includes("/") || storedName.includes("\\")) {
      return reply.code(400).send({ error: "Nombre no válido" });
    }
    const cert = db.select().from(certificates).where(eq(certificates.storedName, storedName)).get();
    if (!cert) return reply.code(404).send({ error: "Certificado no encontrado" });
    if (!certInCenter(cert.id, link.centerId)) return reply.code(404).send({ error: "Certificado no encontrado" });
    const file = path.join(uploadsDir, storedName);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: "Archivo no disponible" });
    return reply.type("application/pdf").send(fs.createReadStream(file));
  });
}