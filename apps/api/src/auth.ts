import type { FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "./db/client.ts";
import { users } from "./db/schema.ts";
import type { UserRole } from "@biomed/shared";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthUser;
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
  req.authUser = { id: row.id, name: row.name, email: row.email, role: row.role as UserRole };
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