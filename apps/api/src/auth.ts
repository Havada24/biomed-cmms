import type { FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { db } from "./db/client.ts";
import { centers, users } from "./db/schema.ts";
import type { UserRole } from "@biomed/shared";

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  email: string;
  role: UserRole;
  /** Centro al que pertenece el usuario (null cuando no aplica aún). */
  centerId: number | null;
  /** Administrador global: puede gestionar centros y operar en cualquiera vía X-Centro. */
  superadmin: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthUser;
    /**
     * Centro efectivo de la petición: el del usuario, o el elegido por un
     * superadministrador mediante la cabecera `X-Centro`. `null` con
     * superadmin sin centro = vista global (sin filtro por centro).
     */
    centerId?: number | null;
    isSuperadmin?: boolean;
  }
}

/** Columna `center_id` de las tablas de dominio (tandas). */

/**
 * Condición de scope por centro para un listado: `undefined` (ignorada por
 * `and()`) cuando la petición es global (superadmin sin X-Centro).
 */
export function scopeByCenter(column: SQLiteColumn, req: FastifyRequest) {
  const centerId = req.centerId;
  return centerId == null ? undefined : eq(column, centerId);
}

/** Guard para operaciones de escritura que necesitan un centro concreto. */
export function requireCenter(req: FastifyRequest, reply: FastifyReply) {
  if (req.centerId == null) {
    return reply.code(400).send({ error: "Selecciona un centro para esta operación" });
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return reply.code(401).send({ error: "No autorizado: token inválido o ausente" });
  }
  const payload = req.user as { sub?: string | number; tv?: number } | undefined;
  const sub = payload?.sub;
  if (sub == null) return reply.code(401).send({ error: "No autorizado" });
  const row = db.select().from(users).where(eq(users.id, Number(sub))).get();
  if (!row || !row.active) return reply.code(401).send({ error: "Usuario inactivo o inexistente" });
  // Revocación de sesiones: un token emitido antes del último cambio de contraseña
  // (o con otra versión) deja de ser válido (TTL 12 h ya no es suficiente).
  if ((payload?.tv ?? 0) !== row.tokenVersion) {
    return reply.code(401).send({ error: "Sesión invalidada: cambió la contraseña de este usuario" });
  }

  const superadmin = Boolean(row.superadmin);
  let centerId: number | null = row.centerId ?? null;
  if (superadmin) {
    // El superadmin opera en el centro de la cabecera X-Centro; sin ella, global.
    const override = req.headers["x-centro"];
    const parsed = typeof override === "string" && /^\d+$/.test(override) ? Number(override) : NaN;
    if (Number.isInteger(parsed) && parsed > 0) {
      const exists = db.select({ id: centers.id }).from(centers).where(eq(centers.id, parsed)).get();
      centerId = exists ? parsed : null;
    } else {
      centerId = null;
    }
  }

  req.authUser = { id: row.id, name: row.name, username: row.username, email: row.email, role: row.role as UserRole, centerId, superadmin };
  req.centerId = centerId;
  req.isSuperadmin = superadmin;
}

export function requireRole(...roles: UserRole[]) {
  return async function (req: FastifyRequest, reply: FastifyReply) {
    const denied = await requireAuth(req, reply);
    // requireAuth ya respondió 401 (token inválido / usuario inactivo)
    if (denied) return denied;
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      return reply.code(403).send({ error: "Acceso denegado para tu rol" });
    }
  };
}

/** requireRole("admin") que además exige superadministrador global. */
export async function requireSuperadmin(req: FastifyRequest, reply: FastifyReply) {
  const denied = await requireRole("admin")(req, reply);
  if (denied) return denied;
  if (!req.isSuperadmin) {
    return reply.code(403).send({ error: "Solo el administrador global puede hacer esta operación" });
  }
}