import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { attachments, equipment, workOrders } from "../db/schema.ts";
import { requireRole } from "../auth.ts";

const baseDir = process.env.BIOMED_DATA_DIR
  ? path.resolve(process.env.BIOMED_DATA_DIR)
  : path.resolve(process.cwd(), "data");
export const uploadsDir = path.join(baseDir, "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

/**
 * Tipos permitidos para adjuntos (bloquea .html/.svg/.exe y cualquier cosa que
 * un navegador pueda ejecutar o renderizar inline en el origen de la SPA).
 * Cada entrada valida además la firma (magic bytes) para evitar tipo declarado
 * falso con payload ejecutable.
 */
const ALLOWED_TYPES: Record<string, { ext: string; magic: (buf: Buffer) => boolean }> = {
  "image/jpeg": {
    ext: ".jpg",
    magic: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  "image/png": {
    ext: ".png",
    magic: (b) =>
      b.length > 8 &&
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  "image/webp": {
    ext: ".webp",
    magic: (b) =>
      b.length > 12 &&
      b.subarray(0, 4).toString("ascii") === "RIFF" &&
      b.subarray(8, 12).toString("ascii") === "WEBP",
  },
  "application/pdf": {
    ext: ".pdf",
    magic: (b) => b.length > 4 && b.subarray(0, 4).toString("ascii") === "%PDF",
  },
};

/** Los campos de formulario de @fastify/multipart pueden llegar como string o { value } */
function fieldValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "value" in (v as object)) return String((v as { value: unknown }).value);
  return "";
}

const toPublic = (r: typeof attachments.$inferSelect) => ({ ...r, url: `/uploads/${r.storedName}` });

/** Centro al que pertenece la entidad adjuntada (equipos y OTs son por centro). */
function entityCenter(entityType: "equipment" | "work_order", entityId: number): number | null {
  if (entityType === "equipment") {
    return db.select({ centerId: equipment.centerId }).from(equipment).where(eq(equipment.id, entityId)).get()?.centerId ?? null;
  }
  return db.select({ centerId: workOrders.centerId }).from(workOrders).where(eq(workOrders.id, entityId)).get()?.centerId ?? null;
}

export async function attachmentRoutes(app: FastifyInstance) {
  // Listar adjuntos de una entidad
  app.get("/api/attachments", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const query = z
      .object({ entityType: z.enum(["equipment", "work_order"]), entityId: z.coerce.number().int() })
      .safeParse(req.query);
    if (!query.success) return [];
    if (req.centerId != null && entityCenter(query.data.entityType, query.data.entityId) !== req.centerId) return [];
    const rows = db
      .select()
      .from(attachments)
      .where(and(eq(attachments.entityType, query.data.entityType), eq(attachments.entityId, query.data.entityId)))
      .all();
    return rows.map(toPublic).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  // Subir adjuntos (multipart)
  app.post("/api/attachments", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const part = await req.file({ limits: { fileSize: MAX_SIZE, files: 1 } });
    if (!part) return reply.code(400).send({ error: "El archivo no se pudo leer" });

    const meta = z
      .object({ entityType: z.enum(["equipment", "work_order"]), entityId: z.coerce.number().int() })
      .safeParse({ entityType: fieldValue(part.fields.entityType), entityId: fieldValue(part.fields.entityId) });
    if (!meta.success) return reply.code(400).send({ error: "Faltan entityType/entityId en el formulario" });
    if (req.centerId != null && entityCenter(meta.data.entityType, meta.data.entityId) !== req.centerId) {
      return reply.code(404).send({ error: "La entidad no pertenece a este centro" });
    }

    const declared = (part.mimetype || "").toLowerCase();
    const allowed = ALLOWED_TYPES[declared];
    if (!allowed) {
      return reply.code(415).send({ error: "Tipo de archivo no permitido (jpg, png, webp o pdf)" });
    }

    const buf = await part.toBuffer();
    if (buf.length === 0) return reply.code(400).send({ error: "Archivo vacío" });
    if (buf.length > MAX_SIZE) return reply.code(413).send({ error: "El archivo supera los 10 MB" });
    if (!allowed.magic(buf)) {
      return reply.code(415).send({ error: "El contenido del archivo no coincide con su tipo declarado" });
    }

    // Nombre interno nuestro (UUID + extensión segura): imposible traversal/sobreescritura
    const storedName = `att-${randomUUID()}${allowed.ext}`;
    await fs.promises.writeFile(path.join(uploadsDir, storedName), buf);

    const row = db
      .insert(attachments)
      .values({
        entityType: meta.data.entityType,
        entityId: meta.data.entityId,
        filename: path.basename(part.filename || "adjunto").slice(0, 200) || "adjunto",
        storedName,
        mime: declared,
        size: buf.length,
        uploadedBy: req.authUser!.name,
        createdAt: now(),
      })
      .returning()
      .get();

    return reply.code(201).send(toPublic(row));
  });

  // Eliminar adjunto
  app.delete("/api/attachments/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(attachments).where(eq(attachments.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Adjunto no encontrado" });
    if (req.centerId != null && entityCenter(row.entityType, row.entityId) !== req.centerId) return reply.code(404).send({ error: "Adjunto no encontrado" });
    try {
      await fs.promises.unlink(path.join(uploadsDir, row.storedName));
    } catch {
      /* el archivo puede no existir; seguimos */
    }
    db.delete(attachments).where(eq(attachments.id, id)).run();
    return { ok: true };
  });
}