import type { FastifyReply, FastifyRequest } from "fastify";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, now } from "../db/client.ts";
import { apiKeys } from "../db/schema.ts";

export interface ApiKeyAuth {
  id: number;
  name: string;
  /** Centro al que pertenece la clave: la API pública solo ve sus datos. */
  centerId: number;
}

declare module "fastify" {
  interface FastifyRequest {
    apiKey?: ApiKeyAuth;
  }
}

/**
 * Claves de API pública para integraciones externas (BIE / HIS / dashboards).
 *
 * El secreto (formato `bcm_<hex>`) solo se muestra una vez en la creación; en
 * BD se guarda únicamente su SHA-256 y un prefijo identificativo, de forma que
 * un volcado de la BD no expone las claves.
 */

export function generateApiKey(name: string, createdBy: string, centerId?: number | null): string {
  const secret = `bcm_${randomBytes(24).toString("hex")}`;
  const hash = createHash("sha256").update(secret).digest("hex");
  db.insert(apiKeys)
    .values({ name, keyHash: hash, keyPrefix: secret.slice(0, 12), createdBy, centerId: centerId ?? 1, createdAt: now() })
    .run();
  return secret;
}

/** Autenticación Bearer con una clave de API activa. */
export async function requireApiKey(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token.startsWith("bcm_")) {
    return reply.code(401).send({ error: "API key inválida o ausente" });
  }
  const hash = createHash("sha256").update(token).digest("hex");
  const row = db.select().from(apiKeys).where(eq(apiKeys.keyHash, hash)).get();
  if (!row || !row.active) {
    return reply.code(401).send({ error: "API key inválida o desactivada" });
  }
  db.update(apiKeys).set({ lastUsedAt: now() }).where(eq(apiKeys.id, row.id)).run();
  req.apiKey = { id: row.id, name: row.name, centerId: row.centerId };
}