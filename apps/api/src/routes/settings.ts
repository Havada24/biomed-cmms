import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.ts";
import { notifications } from "../db/schema.ts";
import { smtpSettingsSchema, centerSettingsSchema, type SmtpSettings } from "@biomed/shared";
import { getSmtpSettings, saveSmtpSettings, sendEmail } from "../lib/mailer.ts";
import { getCenterSettings, saveCenterSettings, getFlag, setFlag, setSetting, getSetting } from "../lib/settings.ts";
import { requireAuth, requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/** La contraseña SMTP nunca se devuelve en claro: se enmascara en las respuestas */
const SMTP_PASS_MASK = "********";
const maskSmtp = (s: SmtpSettings): SmtpSettings => (s.pass ? { ...s, pass: SMTP_PASS_MASK } : s);

export async function settingsRoutes(app: FastifyInstance) {
  // Configuración completa (solo admin): SMTP + centro + flags
  app.get("/api/settings", { preHandler: requireRole("admin") }, async () => {
    const smtp = await getSmtpSettings();
    return {
      smtp: maskSmtp(smtp),
      center: getCenterSettings(),
      flags: { requerirChecklistCierre: getFlag("requerir_checklist_cierre", false) },
      backup: { lastAutomatic: getSetting("backup_last_automatic") },
    };
  });

  app.put("/api/settings", { preHandler: requireRole("admin") }, async (req, reply) => {
    const body = z
      .object({
        smtp: smtpSettingsSchema.optional(),
        center: centerSettingsSchema.optional(),
        requerirChecklistCierre: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Configuración inválida", details: body.error.flatten() });

    if (body.data.smtp) {
      // Si el cliente devuelve el valor enmascarado, conserva la contraseña guardada
      const existing = await getSmtpSettings();
      const pass = body.data.smtp.pass === SMTP_PASS_MASK ? existing.pass : body.data.smtp.pass;
      await saveSmtpSettings({ ...body.data.smtp, pass });
    }
    if (body.data.center) saveCenterSettings(body.data.center);
    if (body.data.requerirChecklistCierre !== undefined) setFlag("requerir_checklist_cierre", body.data.requerirChecklistCierre);

    audit(req.authUser!.name, "configuración_actualizada", "settings", null, {
      keys: Object.keys(body.data).filter((k) => body.data[k as keyof typeof body.data] !== undefined),
    });
    return {
      ok: true,
      smtp: maskSmtp(await getSmtpSettings()),
      center: getCenterSettings(),
      flags: { requerirChecklistCierre: getFlag("requerir_checklist_cierre", false) },
      backup: { lastAutomatic: getSetting("backup_last_automatic") },
    };
  });

  // Datos públicos para la web: centro + flags (cualquier usuario autenticado)
  app.get("/api/settings/public", { preHandler: requireAuth }, async () => ({
    center: getCenterSettings(),
    requerirChecklistCierre: getFlag("requerir_checklist_cierre", false),
  }));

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