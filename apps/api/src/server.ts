import "dotenv/config";
import Fastify from "fastify";
import fs from "node:fs";
import path from "node:path";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";

import { authRoutes } from "./routes/auth.ts";
import { equipmentRoutes } from "./routes/equipment.ts";
import { workOrderRoutes } from "./routes/work-orders.ts";
import { pmRoutes } from "./routes/pm.ts";
import { requestRoutes } from "./routes/requests.ts";
import { testRoutes } from "./routes/tests.ts";
import { dashboardRoutes } from "./routes/dashboard.ts";
import { calibrationRoutes } from "./routes/calibration.ts";
import { alertRoutes } from "./routes/alerts.ts";
import { userRoutes } from "./routes/users.ts";
import { settingsRoutes } from "./routes/settings.ts";
import { attachmentRoutes, uploadsDir } from "./routes/attachments.ts";
import { reportRoutes } from "./routes/reports.ts";
import { auditRoutes } from "./routes/audit.ts";
import { testTemplateRoutes } from "./routes/test-templates.ts";
import { partRoutes } from "./routes/parts.ts";
import { contractRoutes } from "./routes/contracts.ts";
import { certificateRoutes } from "./routes/certificates.ts";
import { notificationRoutes } from "./routes/notifications.ts";
import { adminRoutes } from "./routes/admin.ts";
import { purchaseOrderRoutes } from "./routes/purchase-orders.ts";
import { shareRoutes } from "./routes/share.ts";
import { nonConformityRoutes } from "./routes/non-conformities.ts";
import { requireAuth } from "./auth.ts";
import { startScheduler } from "./lib/scheduler.ts";

const app = Fastify({ logger: true });

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? "0.0.0.0";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-me-in-production";
if (JWT_SECRET === "dev-secret-change-me-in-production") {
  app.log.warn("⚠️  JWT_SECRET no definido en el entorno. Copia .env.example a .env y configura un secreto propio.");
}

await app.register(cors, { origin: true });
await app.register(jwt, { secret: JWT_SECRET });
await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
fs.mkdirSync(uploadsDir, { recursive: true });

// Adjuntos y certificados: solo accesibles con sesión (RGPD / ISO 9001)
// El wildcard está desactivado; servimos /uploads/* bajo preHandler=requireAuth.
await app.register(fastifyStatic, {
  root: uploadsDir,
  prefix: "/uploads/",
  wildcard: false,
  index: false,
  decorateReply: true,
});
app.get("/uploads/*", { preHandler: requireAuth }, (req, reply) => {
  const file = (req.params as { "*": string })["*"];
  return reply.sendFile(file);
});

await app.register(authRoutes);
await app.register(equipmentRoutes);
await app.register(workOrderRoutes);
await app.register(pmRoutes);
await app.register(requestRoutes);
await app.register(testRoutes);
await app.register(dashboardRoutes);
await app.register(calibrationRoutes);
await app.register(alertRoutes);
await app.register(userRoutes);
await app.register(settingsRoutes);
await app.register(attachmentRoutes);
await app.register(reportRoutes);
await app.register(auditRoutes);
await app.register(testTemplateRoutes);
await app.register(partRoutes);
await app.register(contractRoutes);
await app.register(certificateRoutes);
await app.register(notificationRoutes);
await app.register(adminRoutes);
await app.register(purchaseOrderRoutes);
await app.register(shareRoutes);
await app.register(nonConformityRoutes);

app.get("/api/health", async () => ({ status: "ok", time: new Date().toISOString() }));

try {
  await app.listen({ port: PORT, host: HOST });
  // Tareas programadas: PM vencidos, contratos, repuestos bajo mínimo, calibraciones
  startScheduler();
} catch (err) {
  app.log.error(err);
  process.exit(1);
}