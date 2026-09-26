import type { FastifyInstance } from "fastify";
import path from "node:path";
import { requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";
import { backupDatabase } from "../lib/backup.ts";

export async function adminRoutes(app: FastifyInstance) {
  // Copia de seguridad manual de la BD (admin)
  app.post("/api/admin/backup", { preHandler: requireRole("admin") }, async (req, reply) => {
    try {
      const result = await backupDatabase();
      // Nunca se expone la ruta absoluta del servidor: solo nombre y tamaño
      const file = path.basename(result.path);
      audit(req.authUser!.name, "backup_bd", "system", null, { file, size: result.size });
      return { ok: true, file, size: result.size };
    } catch (err) {
      return reply.code(500).send({ error: `Error en el backup: ${(err as Error).message}` });
    }
  });
}