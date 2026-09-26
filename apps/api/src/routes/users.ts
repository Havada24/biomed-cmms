import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { users } from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import type { UserRole } from "@biomed/shared";
import { audit } from "../lib/audit.ts";

const toPublic = (u: { id: number; name: string; email: string; role: string; active: boolean; createdAt: string }) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role as UserRole,
  active: u.active,
  createdAt: u.createdAt,
});

export async function userRoutes(app: FastifyInstance) {
  // Listado de usuarios (solo admin) — sin hashes
  app.get("/api/users", { preHandler: requireRole("admin") }, async () => {
    return db.select().from(users).all().map(toPublic);
  });

  // Editar rol / estado de un usuario (solo admin)
  app.patch("/api/users/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({
        role: z.enum(["admin", "tecnico", "enfermeria"]).optional(),
        active: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    if (body.data.active === false && req.authUser!.id === id) {
      return reply.code(400).send({ error: "No puedes desactivar tu propia cuenta" });
    }
    const existing = db.select().from(users).where(eq(users.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Usuario no encontrado" });
    const row = db.update(users).set(body.data).where(eq(users.id, id)).returning().get();
    audit(req.authUser!.name, "usuario_actualizado", "user", id, body.data);
    return toPublic(row);
  });

  // Reset de contraseña por un administrador (p. ej. acceso perdido)
  app.post("/api/users/:id/reset-password", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ newPassword: z.string().min(6) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "La contraseña debe tener al menos 6 caracteres" });
    const existing = db.select().from(users).where(eq(users.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Usuario no encontrado" });
    db.update(users).set({ passwordHash: await bcrypt.hash(body.data.newPassword, 10), tokenVersion: sql`${users.tokenVersion} + 1` }).where(eq(users.id, id)).run();
    audit(req.authUser!.name, "password_reseteada", "user", id, { target: existing.email });
    return { ok: true };
  });
}