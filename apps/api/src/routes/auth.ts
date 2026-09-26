import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { users } from "../db/schema.ts";
import { loginRequestSchema } from "@biomed/shared";
import { now } from "../db/client.ts";
import { requireAuth, requireRole, requireCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

export async function authRoutes(app: FastifyInstance) {
  // Anti fuerza bruta: 10 intentos por minuto por IP
  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
    const body = loginRequestSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Email o contraseña no válidos" });

    const { email, password } = body.data;
    const user = db.select().from(users).where(eq(users.email, email.toLowerCase())).get();
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return reply.code(401).send({ error: "Credenciales incorrectas" });
    }
    if (!user.active) return reply.code(403).send({ error: "Usuario desactivado" });

    const token = app.jwt.sign(
      { sub: String(user.id), name: user.name, email: user.email, role: user.role, tv: user.tokenVersion },
      { expiresIn: "12h" }
    );
    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        active: true,
        centerId: user.centerId,
        superadmin: Boolean(user.superadmin),
        createdAt: user.createdAt,
      },
    };
  });

  app.get("/api/auth/me", { preHandler: requireAuth }, async (req) => req.authUser);

  app.post("/api/auth/register", { preHandler: requireRole("admin") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const schema = z.object({
      name: z.string().min(2).max(120),
      email: z.string().email().max(255),
      password: z.string().min(6).max(128),
      role: z.enum(["admin", "tecnico", "enfermeria"]),
    });
    const body = schema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const { name, email, password, role } = body.data;
    const exists = db.select().from(users).where(eq(users.email, email.toLowerCase())).get();
    if (exists) return reply.code(409).send({ error: "El email ya existe" });
    const row = db
      .insert(users)
      .values({
        name,
        email: email.toLowerCase(),
        passwordHash: await bcrypt.hash(password, 10),
        role,
        active: true,
        superadmin: false,
        centerId: req.centerId!,
        createdAt: now(),
      })
      .returning()
      .get();
    audit(req.authUser!.name, "usuario_creado", "user", row.id, { email: row.email, role });
    return { id: row.id, name: row.name, email: row.email, role: row.role, active: true, centerId: row.centerId, superadmin: false, createdAt: row.createdAt };
  });

  // Cambio de contraseña por el propio usuario (sesión iniciada)
  app.post("/api/auth/change-password", { preHandler: requireAuth }, async (req, reply) => {
    const body = z
      .object({ currentPassword: z.string().min(1), newPassword: z.string().min(6) })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "La nueva contraseña debe tener al menos 6 caracteres" });
    const user = db.select().from(users).where(eq(users.id, req.authUser!.id)).get();
    if (!user || !(await bcrypt.compare(body.data.currentPassword, user.passwordHash))) {
      return reply.code(401).send({ error: "La contraseña actual no es correcta" });
    }
    db.update(users)
      .set({ passwordHash: await bcrypt.hash(body.data.newPassword, 10), tokenVersion: sql`${users.tokenVersion} + 1` })
      .where(eq(users.id, user.id))
      .run();
    audit(req.authUser!.name, "password_cambiada", "user", user.id, {});
    return { ok: true };
  });
}