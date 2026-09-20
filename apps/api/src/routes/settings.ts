import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.ts";
import { notifications } from "../db/schema.ts";
import { smtpSettingsSchema } from "@biomed/shared";
import { getSmtpSettings, saveSmtpSettings, sendEmail } from "../lib/mailer.ts";
import { requireRole } from "../auth.ts";

export async function settingsRoutes(app: FastifyInstance) {
  // Configuración SMTP (solo admin)
  app.get("/api/settings", { preHandler: requireRole("admin") }, async () => {
    const settings = await getSmtpSettings();
    return { smtp: settings };
  });

  app.put("/api/settings", { preHandler: requireRole("admin") }, async (req, reply) => {
    const body = smtpSettingsSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Configuración SMTP inválida" });
    await saveSmtpSettings(body.data);
    return { ok: true, smtp: body.data };
  });

  // Enviar email de prueba con la configuración guardada
  app.post("/api/settings/test", { preHandler: requireRole("admin") }, async (req, reply) => {
    const body = z.object({ to: z.string().email() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Email destino inválido" });
    const smtp = await getSmtpSettings();
    if (!smtp.host) return reply.code(400).send({ error: "Configura primero un servidor SMTP antes de probar" });
    try {
      await sendEmail(smtp, body.data.to, "Prueba Biomed CMMS", "Si recibes este correo, la configuración SMTP es correcta.");
      return { ok: true, message: "Email de prueba enviado correctamente" };
    } catch (err) {
      return reply.code(500).send({ error: `Error de envío: ${(err as Error).message}` });
    }
  });

  // Registro de notificaciones (hasta 200 recientes)
  app.get("/api/notifications", { preHandler: requireRole("admin") }, async () => {
    const rows = db.select().from(notifications).all();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
  });
}