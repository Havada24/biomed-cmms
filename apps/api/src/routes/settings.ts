import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { centers, notifications } from "../db/schema.ts";
import { smtpSettingsSchema, centerSettingsSchema, type SmtpSettings } from "@biomed/shared";
import { getSmtpSettings, saveSmtpSettings, sendEmail } from "../lib/mailer.ts";
import { getCenterSettings, saveCenterSettings, getFlag, setFlag, setSetting, getSetting } from "../lib/settings.ts";
import { requireAuth, requireRole, requireCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/** La contraseña SMTP nunca se devuelve en claro: se enmascara en las respuestas */
const SMTP_PASS_MASK = "********";
const maskSmtp = (s: SmtpSettings): SmtpSettings => (s.pass ? { ...s, pass: SMTP_PASS_MASK } : s);

export async function settingsRoutes(app: FastifyInstance) {
  // Configuración completa (solo admin): SMTP + centro + flags, del centro actual
  app.get("/api/settings", { preHandler: requireRole("admin") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const centerId = req.centerId!;
    const smtp = await getSmtpSettings(centerId);
    return {
      smtp: maskSmtp(smtp),
      center: getCenterSettings(centerId),
      flags: { requerirChecklistCierre: getFlag("requerir_checklist_cierre", false, centerId) },
      backup: { lastAutomatic: getSetting("backup_last_automatic", 1) },
    };
  });

  app.put("/api/settings", { preHandler: requireRole("admin") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const centerId = req.centerId!;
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
      const existing = await getSmtpSettings(centerId);
      const pass = body.data.smtp.pass === SMTP_PASS_MASK ? existing.pass : body.data.smtp.pass;
      await saveSmtpSettings({ ...body.data.smtp, pass }, centerId);
    }
    if (body.data.center) saveCenterSettings(body.data.center, centerId);
    if (body.data.requerirChecklistCierre !== undefined) setFlag("requerir_checklist_cierre", body.data.requerirChecklistCierre, centerId);

    audit(req.authUser!.name, "configuración_actualizada", "settings", centerId, {
      center: (db.select({ name: centers.name }).from(centers).where(eq(centers.id, centerId)).get()?.name ?? centerId) as unknown,
      keys: Object.keys(body.data).filter((k) => body.data[k as keyof typeof body.data] !== undefined),
    });
    return {
      ok: true,
      smtp: maskSmtp(await getSmtpSettings(centerId)),
      center: getCenterSettings(centerId),
      flags: { requerirChecklistCierre: getFlag("requerir_checklist_cierre", false, centerId) },
      backup: { lastAutomatic: getSetting("backup_last_automatic", 1) },
    };
  });

  // Datos públicos para la web: centro + flags (cualquier usuario autenticado)
  app.get("/api/settings/public", { preHandler: requireAuth }, async (req) => {
    // Un superadmin sin centro concreto ve los datos del centro de referencia.
    const centerId = req.centerId ?? 1;
    return {
      center: getCenterSettings(centerId),
      requerirChecklistCierre: getFlag("requerir_checklist_cierre", false, centerId),
    };
  });

  // Enviar email de prueba con la configuración guardada
  app.post("/api/settings/test", { preHandler: requireRole("admin") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = z.object({ to: z.string().email() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Email destino inválido" });
    const smtp = await getSmtpSettings(req.centerId);
    if (!smtp.host) return reply.code(400).send({ error: "Configura primero un servidor SMTP antes de probar" });
    try {
      await sendEmail(smtp, body.data.to, "Prueba Biomed CMMS", "Si recibes este correo, la configuración SMTP es correcta.");
      return { ok: true, message: "Email de prueba enviado correctamente" };
    } catch (err) {
      return reply.code(500).send({ error: `Error de envío: ${(err as Error).message}` });
    }
  });

  // Registro de notificaciones (hasta 200 recientes) del centro actual.
  // El ordenado y el corte van en SQL: la versión anterior cargaba la tabla
  // entera en memoria y ordenaba en JS (~464 ms con 38.000 notificaciones).
  app.get("/api/notifications", { preHandler: requireRole("admin") }, async (req) => {
    const scope = req.centerId == null ? undefined : eq(notifications.centerId, req.centerId);
    return db
      .select()
      .from(notifications)
      .where(scope)
      .orderBy(desc(notifications.createdAt))
      .limit(200)
      .all();
  });
}