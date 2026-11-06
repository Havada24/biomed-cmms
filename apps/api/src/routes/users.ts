import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { centers, users } from "../db/schema.ts";
import { requireRole } from "../auth.ts";
import type { UserRole } from "@biomed/shared";
import { audit } from "../lib/audit.ts";

const toPublic = (u: {
  id: number;
  name: string;
  username: string;
  email: string;
  role: string;
  active: boolean;
  superadmin: boolean;
  centerId: number | null;
  createdAt: string;
  centerName?: string | null;
}) => ({
  id: u.id,
  name: u.name,
  username: u.username,
  email: u.email,
  role: u.role as UserRole,
  active: u.active,
  superadmin: u.superadmin,
  centerId: u.centerId,
  centerName: u.centerName ?? null,
  createdAt: u.createdAt,
});

/** Mapa id → nombre de centro (para mostrar el centro de cada usuario). */
function centerNames(): Map<number, string> {
  return new Map(db.select({ id: centers.id, name: centers.name }).from(centers).all().map((c) => [c.id, c.name]));
}

export async function userRoutes(app: FastifyInstance) {
  // Listado de usuarios (solo admin). El admin de un centro ve solo su centro;
  // el superadmin global ve todos.
  app.get("/api/users", { preHandler: requireRole("admin") }, async (req) => {
    const names = centerNames();
    const conds = req.isSuperadmin || req.centerId == null ? [] : [eq(users.centerId, req.centerId)];
    return db
      .select()
      .from(users)
      .where(conds.length ? and(...conds) : undefined)
      .all()
      .map((u) => toPublic({ ...u, superadmin: Boolean(u.superadmin), centerName: u.centerId == null ? null : names.get(u.centerId) ?? null }));
  });

  // Editar rol / estado / centro de un usuario (solo admin; el cambio de centro
  // es exclusivo del superadmin global)
  app.patch("/api/users/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    if (req.body === undefined || req.body === null || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body as object).length === 0) {
      return reply.code(400).send({ error: "No hay campos para actualizar" });
    }
    const body = z
      .object({
        role: z.enum(["admin", "tecnico", "enfermeria"]).optional(),
        active: z.boolean().optional(),
        centerId: z.number().int().positive().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(users).where(eq(users.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Usuario no encontrado" });
    if (!req.isSuperadmin) {
      // El admin de un centro solo administra usuarios de su propio centro.
      if (existing.centerId !== req.centerId) return reply.code(404).send({ error: "Usuario no encontrado" });
      if (existing.superadmin) return reply.code(403).send({ error: "No puedes modificar a un administrador global" });
      if (body.data.centerId !== undefined) return reply.code(403).send({ error: "Solo el administrador global puede cambiar el centro de un usuario" });
    }
    if (body.data.active === false && req.authUser!.id === id) {
      return reply.code(400).send({ error: "No puedes desactivar tu propia cuenta" });
    }
    const isSelf = req.authUser!.id === id;
    if (body.data.role && isSelf && body.data.role !== existing.role) {
      return reply.code(400).send({ error: "No puedes cambiar tu propio rol" });
    }
    if (body.data.centerId !== undefined) {
      const c = db.select({ id: centers.id }).from(centers).where(eq(centers.id, body.data.centerId)).get();
      if (!c) return reply.code(400).send({ error: "El centro indicado no existe" });
    }
    // Regla de último administrador: ni el centro se queda sin admin (no
    // superadmin) ni se degrada al único administrador global.
    if (existing.role === "admin" && existing.active) {
      const all = db.select().from(users).all();
      const admins = all.filter((u) => u.active && u.role === "admin");
      const demoting = body.data.role !== undefined && body.data.role !== "admin";
      const deactivating = body.data.active === false;
      if (demoting || deactivating) {
        const covering = admins.filter((u) => u.superadmin || (!existing.superadmin && !u.superadmin && u.centerId === existing.centerId));
        const remains = covering.filter((u) => u.id !== id || !deactivating);
        if (remains.length <= 0) {
          return reply.code(400).send({ error: "No se puede degradar o desactivar al último administrador activo de este centro" });
        }
      }
    }
    const row = db.update(users).set(body.data).where(eq(users.id, id)).returning().get();
    audit(req.authUser!.name, "usuario_actualizado", "user", id, body.data);
    const names = centerNames();
    return toPublic({ ...row, superadmin: Boolean(row.superadmin), centerName: names.get(row.centerId) ?? null });
  });

  // Reset de contraseña por un administrador (p. ej. acceso perdido)
  app.post("/api/users/:id/reset-password", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ newPassword: z.string().min(6) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "La contraseña debe tener al menos 6 caracteres" });
    const existing = db.select().from(users).where(eq(users.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Usuario no encontrado" });
    if (!req.isSuperadmin && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Usuario no encontrado" });
    db.update(users).set({ passwordHash: await bcrypt.hash(body.data.newPassword, 10), tokenVersion: sql`${users.tokenVersion} + 1` }).where(eq(users.id, id)).run();
    audit(req.authUser!.name, "password_reseteada", "user", id, { target: existing.username });
    return { ok: true };
  });
}