import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { attachments } from "../db/schema.ts";
import { requireRole } from "../auth.ts";

const baseDir = process.env.BIOMED_DATA_DIR
  ? path.resolve(process.env.BIOMED_DATA_DIR)
  : path.resolve(process.cwd(), "data");
export const uploadsDir = path.join(baseDir, "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

/** Los campos de formulario de @fastify/multipart pueden llegar como string o { value } */
function fieldValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "value" in (v as object)) return String((v as { value: unknown }).value);
  return "";
}

const toPublic = (r: typeof attachments.$inferSelect) => ({ ...r, url: `/uploads/${r.storedName}` });

export async function attachmentRoutes(app: FastifyInstance) {
  // Listar adjuntos de una entidad
  app.get("/api/attachments", { preHandler: requireRole("admin", "tecnico") }, async (req) => {
    const query = z
      .object({ entityType: z.enum(["equipment", "work_order"]), entityId: z.coerce.number().int() })
      .safeParse(req.query);
    if (!query.success) return [];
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

    const ext = path.extname(part.filename).slice(0, 12).toLowerCase();
    const storedName = `att-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    const buf = await part.toBuffer();
    if (buf.length === 0) return reply.code(400).send({ error: "Archivo vacío" });

    await fs.promises.writeFile(path.join(uploadsDir, storedName), buf);

    const row = db
      .insert(attachments)
      .values({
        entityType: meta.data.entityType,
        entityId: meta.data.entityId,
        filename: part.filename.slice(0, 200),
        storedName,
        mime: part.mimetype || "application/octet-stream",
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
    try {
      await fs.promises.unlink(path.join(uploadsDir, row.storedName));
    } catch {
      /* el archivo puede no existir; seguimos */
    }
    db.delete(attachments).where(eq(attachments.id, id)).run();
    return { ok: true };
  });
}