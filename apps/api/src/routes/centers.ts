import type { FastifyInstance } from "fastify";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { centers } from "../db/schema.ts";
import { requireAuth, requireSuperadmin } from "../auth.ts";
import { centerInputSchema } from "@biomed/shared";
import { audit } from "../lib/audit.ts";

export async function centerRoutes(app: FastifyInstance) {
  // Lista de centros: el superadmin global ve todos; el resto solo su centro.
  app.get("/api/centers", { preHandler: requireAuth }, async (req) => {
    const rows = req.isSuperadmin
      ? db.select().from(centers).orderBy(asc(centers.name)).all()
      : db.select().from(centers).where(req.centerId == null ? undefined : eq(centers.id, req.centerId)).orderBy(asc(centers.name)).all();
    return rows.map((c) => ({ id: c.id, name: c.name, code: c.code, active: Boolean(c.active), createdAt: c.createdAt }));
  });

  // Crear un centro (solo administrador global)
  app.post("/api/centers", { preHandler: requireSuperadmin }, async (req, reply) => {
    const body = centerInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos del centro inválidos" });
    const { name, code } = body.data;
    const exists = db.select({ id: centers.id }).from(centers).where(eq(centers.code, code.toLowerCase())).get();
    if (exists) return reply.code(409).send({ error: "Ya existe un centro con ese código" });
    const row = db
      .insert(centers)
      .values({ name, code: code.toLowerCase(), active: true, createdAt: now() })
      .returning()
      .get();
    audit(req.authUser!.name, "centro_creado", "center", row.id, { name, code });
    return reply.code(201).send({ id: row.id, name: row.name, code: row.code, active: true, createdAt: row.createdAt });
  });

  // Editar nombre / código / actividad de un centro (solo administrador global)
  app.patch("/api/centers/:id", { preHandler: requireSuperadmin }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        name: z.string().min(2).max(120).optional(),
        code: z.string().min(2).max(40).regex(/^[a-z0-9_-]+$/).optional(),
        active: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(centers).where(eq(centers.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Centro no encontrado" });
    if (body.data.active === false && req.centerId === id) {
      return reply.code(400).send({ error: "No puedes desactivar el centro en el que estás trabajando ahora" });
    }
    if (body.data.active === false) {
      const actives = db.select({ id: centers.id }).from(centers).where(eq(centers.active, true)).all().length;
      if (actives <= 1) return reply.code(400).send({ error: "No se puede desactivar el último centro activo" });
    }
    if (body.data.code) {
      const clash = db.select({ id: centers.id }).from(centers).where(eq(centers.code, body.data.code.toLowerCase())).get();
      if (clash && clash.id !== id) return reply.code(409).send({ error: "Ya existe un centro con ese código" });
    }
    const patch: Record<string, unknown> = {};
    if (body.data.name) patch.name = body.data.name;
    if (body.data.code) patch.code = body.data.code.toLowerCase();
    if (body.data.active !== undefined) patch.active = body.data.active;
    const row = db.update(centers).set(patch).where(eq(centers.id, id)).returning().get();
    audit(req.authUser!.name, "centro_actualizado", "center", id, patch);
    return { id: row.id, name: row.name, code: row.code, active: Boolean(row.active), createdAt: row.createdAt };
  });
}