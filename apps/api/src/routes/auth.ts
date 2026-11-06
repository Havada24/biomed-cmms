import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { users } from "../db/schema.ts";
import { loginRequestSchema, usernameSchema } from "@biomed/shared";
import { now } from "../db/client.ts";
import { requireAuth, requireRole, requireCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/**
 * Anti fuerza bruta en dos capas:
 *  1) rate-limit de Fastify: 10 intentos/min por IP (config de la ruta);
 *  2) este contador en memoria por usuario y por usuario+IP, que frena ataques
 *     distribuidos (muchas IPs) o dirigidos a una misma cuenta aunque el
 *     atacante cambie de IP. Las claves caducan a los 60 s y se podan.
 */
const WINDOW_MS = 60_000;
const MAX_PER_EMAIL = 20; // intentos/min por cuenta (aunque cambien de IP)
const PAIR_MAX = 10; // intentos/min por cuenta+IP (misma barrera que el rate-limit de la ruta)
const attempts = new Map<string, { n: number; resetAt: number }>();

function hit(key: string, max: number): boolean {
  const nowMs = Date.now();
  if (attempts.size > 5_000) {
    for (const [k, v] of attempts) if (v.resetAt <= nowMs) attempts.delete(k);
  }
  const cur = attempts.get(key);
  if (!cur || cur.resetAt <= nowMs) {
    attempts.set(key, { n: 1, resetAt: nowMs + WINDOW_MS });
    return true;
  }
  cur.n += 1;
  return cur.n <= max;
}
function clearKey(key: string) {
  attempts.delete(key);
}

export async function authRoutes(app: FastifyInstance) {
  // Anti fuerza bruta: 10 intentos por minuto por IP
  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
    const body = loginRequestSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Usuario o contraseña no válidos" });

    const { password } = body.data;
    // Identificador: nombre de usuario (habitual) o email (compatibilidad).
    const identifier = (body.data.username ?? body.data.email ?? "").trim().toLowerCase();
    const userKey = `login:user:${identifier}`;
    const pairKey = `login:pair:${req.ip}|${identifier}`;
    if (!hit(userKey, MAX_PER_EMAIL) || !hit(pairKey, PAIR_MAX)) {
      return reply.code(429).send({ error: "Demasiados intentos de acceso. Espera un minuto." });
    }

    const user = db
      .select()
      .from(users)
      .where(or(eq(users.username, identifier), eq(users.email, identifier)))
      .get();
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return reply.code(401).send({ error: "Credenciales incorrectas" });
    }
    if (!user.active) return reply.code(403).send({ error: "Usuario desactivado" });

    // Acceso correcto: se reinicia el contador de esta cuenta/par
    clearKey(userKey);
    clearKey(pairKey);

    const token = app.jwt.sign(
      { sub: String(user.id), name: user.name, username: user.username, email: user.email, role: user.role, tv: user.tokenVersion },
      { expiresIn: "12h" }
    );
    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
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
      username: usernameSchema,
      email: z.string().email().max(255),
      password: z.string().min(6).max(128),
      role: z.enum(["admin", "tecnico", "enfermeria"]),
    });
    const body = schema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const { name, username, email, password, role } = body.data;
    const existsUser = db.select().from(users).where(eq(users.username, username)).get();
    if (existsUser) return reply.code(409).send({ error: "El nombre de usuario ya existe" });
    const existsEmail = db.select().from(users).where(eq(users.email, email.toLowerCase())).get();
    if (existsEmail) return reply.code(409).send({ error: "El email ya existe" });
    const row = db
      .insert(users)
      .values({
        name,
        username,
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
    audit(req.authUser!.name, "usuario_creado", "user", row.id, { username: row.username, email: row.email, role });
    return { id: row.id, name: row.name, username: row.username, email: row.email, role: row.role, active: true, centerId: row.centerId, superadmin: false, createdAt: row.createdAt };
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