import type { FastifyInstance } from "fastify";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { backupDatabase } from "../lib/backup.ts";

export async function adminRoutes(app: FastifyInstance) {
  // Copia de seguridad manual de la BD (admin)
  app.post("/api/admin/backup", { preHandler: requireRole("admin") }, async (req, reply) => {
    try {
      const result = await backupDatabase();
      audit(req.authUser!.name, "backup_bd", "system", null, { file: result.path.split("/").pop(), size: result.size });
      return { ok: true, ...result };
    } catch (err) {
      return reply.code(500).send({ error: `Error en el backup: ${(err as Error).message}` });
    }
  });
}