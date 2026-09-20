import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { certificates } from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { uploadsDir } from "./attachments.ts";

const MAX_SIZE = 10 * 1024 * 1024;

function fieldValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "value" in (v as object)) return String((v as { value: unknown }).value);
  return "";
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
    return rows.filter((c) => c.refId === q.data.refId).map(toPublic).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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

    const storedName = `cert-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
    const buf = await part.toBuffer();
    if (buf.length === 0) return reply.code(400).send({ error: "PDF vacío" });
    await fs.promises.writeFile(path.join(uploadsDir, storedName), buf);

    const row = db
      .insert(certificates)
      .values({
        type: meta.data.type,
        refId: meta.data.refId,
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
    });
    return reply.code(201).send(toPublic(row));
  });

  app.delete("/api/certificates/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(certificates).where(eq(certificates.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Certificado no encontrado" });
    try {
      await fs.promises.unlink(path.join(uploadsDir, row.storedName));
    } catch {
      /* ignorar */
    }
    db.delete(certificates).where(eq(certificates.id, id)).run();
    audit(req.authUser!.name, "certificado_eliminado", row.type, row.refId);
    return { ok: true };
  });
}