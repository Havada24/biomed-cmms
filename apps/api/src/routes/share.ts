import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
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
  app.get("/api/share-links", { preHandler: requireRole("admin") }, async (req) => {
    const rows = req.centerId == null
      ? db.select().from(shareLinks).orderBy(desc(shareLinks.createdAt)).all()
      : db.select().from(shareLinks).where(eq(shareLinks.centerId, req.centerId)).orderBy(desc(shareLinks.createdAt)).all();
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

    const eqs = db.select().from(equipment).where(eq(equipment.centerId, link.centerId)).all().filter((e) => e.status !== "baja");
    const porServicio: Record<string, number> = {};
    for (const e of eqs) porServicio[e.department] = (porServicio[e.department] ?? 0) + 1;
    return {
      equipment: {
        total: eqs.length,
        operativo: eqs.filter((e) => e.status === "operativo").length,
        averiado: eqs.filter((e) => e.status === "averiado").length,
        enMantenimiento: eqs.filter((e) => e.status === "en_mantenimiento").length,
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

    let rows = db.select().from(equipment).where(and(eq(equipment.centerId, link.centerId), ne(equipment.status, "baja"))).all();
    if (q.q) {
      const needle = q.q.toLowerCase();
      rows = rows.filter(
        (e) => (e.name ?? "").toLowerCase().includes(needle) || (e.inventoryNo ?? "").toLowerCase().includes(needle) || e.department.toLowerCase().includes(needle)
      );
    }
    const total = rows.length;
    const items = rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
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

    const rows = db.select().from(certificates).orderBy(desc(certificates.createdAt)).all().filter((c) => certInCenter(c.id, link.centerId));
    const withEntity = rows.map((c) => {
      const t = db.select().from(testResults).where(eq(testResults.id, c.refId)).get();
      const eqRow = t ? db.select().from(equipment).where(eq(equipment.id, t.equipmentId)).get() : undefined;
      return {
        id: c.id,
        type: c.type,
        refNo: c.refNo,
        signer: c.signer,
        createdAt: c.createdAt,
        storedName: c.storedName,
        entityName: eqRow ? `${eqRow.name} (${eqRow.inventoryNo ?? eqRow.serial})` : null,
      };
    });
    const total = withEntity.length;
    const items = withEntity.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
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