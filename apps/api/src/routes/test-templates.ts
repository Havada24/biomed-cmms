import type { FastifyInstance } from "fastify";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { testTemplates } from "../db/schema.ts";
import { testTemplateInputSchema } from "@biomed/shared";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";

export async function testTemplateRoutes(app: FastifyInstance) {
  app.get("/api/test-templates", { preHandler: requireRole("admin", "tecnico") }, async () => {
    // Orden en SQL (COLLATE NOCASE ≈ orden sin distinción de mayúsculas en ES)
    return db
      .select()
      .from(testTemplates)
      .orderBy(asc(testTemplates.category), asc(testTemplates.name))
      .limit(500)
      .all();
  });

  app.post("/api/test-templates", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = testTemplateInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db.insert(testTemplates).values({ ...body.data, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "plantilla_creada", "test_template", row.id, { name: row.name });
    return reply.code(201).send(row);
  });

  app.put("/api/test-templates/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = testTemplateInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(testTemplates).where(eq(testTemplates.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Plantilla no encontrada" });
    const row = db.update(testTemplates).set(body.data).where(eq(testTemplates.id, id)).returning().get();
    audit(req.authUser!.name, "plantilla_editada", "test_template", id, { name: row.name });
    return row;
  });

  app.delete("/api/test-templates/:id", { preHandler: requireRole("admin") }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    db.delete(testTemplates).where(eq(testTemplates.id, id)).run();
    audit(req.authUser!.name, "plantilla_eliminada", "test_template", id);
    return { ok: true };
  });
}