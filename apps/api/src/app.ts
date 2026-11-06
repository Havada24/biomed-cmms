import "dotenv/config";
import Fastify from "fastify";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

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
import { pushRoutes } from "./routes/push.ts";
import { publicApiRoutes } from "./routes/public.ts";
import { integrationRoutes } from "./routes/integrations.ts";
import { centerRoutes } from "./routes/centers.ts";
import { supplierRoutes } from "./routes/suppliers.ts";
import { requireAuth } from "./auth.ts";
import { eq } from "drizzle-orm";
import { db, sqlite } from "./db/client.ts";
import { attachments as attachmentRows } from "./db/schema.ts";
import { ZodError } from "zod";
import type { FastifyError } from "fastify";

const DEFAULT_SECRET = "dev-secret-change-me-in-production";

/**
 * Construye la aplicación Fastify completa (rutas, plugins, seguridad).
 * `server.ts` la arranca con listen(); los tests la usan con app.inject()
 * sin abrir puerto.
 */
export async function buildApp(): Promise<FastifyInstance> {
  const NODE_ENV = process.env.NODE_ENV ?? "development";
  // trustProxy: detrás de nginx, req.ip usa X-Forwarded-For {$remote_addr} para
  // que el rate-limit aplique por IP real del cliente y no por la del proxy.
  const app = Fastify({
    logger: NODE_ENV !== "test",
    trustProxy: process.env.TRUST_PROXY === "1" || NODE_ENV === "production",
  });

  // Errores de validación (zod) y 500 en español, sin filtrar detalles internos del servidor
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const zodErr = err instanceof ZodError;
    const status = err.statusCode ?? (zodErr ? 400 : 500);
    if (status >= 500) req.log.error({ err }, "Error interno del servidor");
    const message = zodErr
      ? "Datos de entrada no válidos"
      : status >= 500
        ? "Error interno del servidor"
        : err.message || "Error";
    reply.code(status).send({ error: message });
  });

  const JWT_SECRET = process.env.JWT_SECRET ?? "";
  if (!JWT_SECRET || JWT_SECRET === DEFAULT_SECRET) {
    app.log.warn("⚠️  JWT_SECRET no definido (o usando el valor de ejemplo). Copia .env.example a .env y configura un secreto propio (openssl rand -hex 32).");
    if (NODE_ENV === "production") {
      app.log.fatal("Abortando el arranque: en producción JWT_SECRET debe configurarse en el entorno.");
      process.exit(1);
    }
  }
  const secret = JWT_SECRET || DEFAULT_SECRET;

  // CORS sin reflejar orígenes arbitrarios: allowlist por entorno (ALLOWED_ORIGINS)
  // y, por defecto, solo mismo origen y orígenes de desarrollo local (Vite :5173).
  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // peticiones sin origen (curl, healthchecks)
      if (allowedOrigins.length > 0) return cb(null, allowedOrigins.includes(origin));
      return cb(null, origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:"));
    },
  });
  // Cabeceras de seguridad (helmet): CSP estricta en producción, nosniff,
  // anti-clickjacking y referrer seguro. crossOriginResourcePolicy 'cross-origin'
  // para que la SPA (otro origen) pueda mostrar /uploads/* y certificados.
  // La SPA no carga recursos externos (sin CDNs ni fuentes remotas), así que la
  // política puede ser estricta: scripts solo del propio origen, sin objetos
  // incrustados, y `style-inline` porque React y Tailwind generan estilos
  // inline (atributo style y <style> inyectados).
  await app.register(helmet, {
    contentSecurityPolicy:
      NODE_ENV === "production"
        ? {
            directives: {
              defaultSrc: ["'self'"],
              baseUri: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", "data:", "blob:"],
              mediaSrc: ["'self'", "blob:"],
              fontSrc: ["'self'", "data:"],
              connectSrc: ["'self'", "https://fcm.googleapis.com", "https://updates.push.services.mozilla.com"],
              workerSrc: ["'self'", "blob:"],
              manifestSrc: ["'self'"],
              objectSrc: ["'none'"],
              frameSrc: ["'none'"],
              frameAncestors: ["'none'"],
              formAction: ["'self'"],
              // helmet lo añade por defecto; se quita para no romper despliegues
              // servidos por HTTP puro (sin TLS en el proxy). La subida a HTTPS
              // la acomete el proxy inverso (recomendado en docs/RENDIMIENTO.md).
              upgradeInsecureRequests: null,
            },
          }
        : false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  await app.register(jwt, { secret });
  // Protección básica contra fuerza bruta y abuso: límite global amplio y
  // límites estrictos por ruta (login y API pública de auditoría) en routes/*.
  // RATE_LIMIT_MAX permite ajustarlo en despliegues con IP compartida (NAT,
  // hospital entero tras un proxy), donde 600/min por IP se queda corto.
  await app.register(rateLimit, {
    global: true,
    max: Number(process.env.RATE_LIMIT_MAX ?? 600),
    timeWindow: "1 minute",
    ban: 5,
    errorResponseBuilder: (req, context) => ({
      error: "Demasiadas peticiones. Inténtalo de nuevo en un minuto.",
      statusCode: 429,
    }),
  });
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
  // Tipos MIME seguros que pueden llegar a almacenarse (ver whitelist de
  // attachments.ts); cualquier otra extensión se sirve como octet-stream.
  const MIME_BY_EXT: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
  };
  app.get("/uploads/*", { preHandler: requireAuth }, (req, reply) => {
    const file = (req.params as { "*": string })["*"];
    const safe = path.basename(file); // bloquea traversal en la ruta
    // Control de acceso por adjunto registrado: sin fila en BD no se sirve, y los
    // adjuntos de órdenes de trabajo son solo para mantenimiento (admin/tecnico).
    const meta = db.select().from(attachmentRows).where(eq(attachmentRows.storedName, safe)).get();
    if (!meta) return reply.code(404).send({ error: "Adjunto no encontrado" });
    if (meta.entityType === "work_order" && req.authUser!.role !== "admin" && req.authUser!.role !== "tecnico") {
      return reply.code(403).send({ error: "No tienes acceso a este adjunto" });
    }
    const mime = MIME_BY_EXT[path.extname(safe).toLowerCase()] ?? "application/octet-stream";
    reply.header("Content-Type", mime);
    // Siempre descarga (nunca inline): un adjunto no puede renderizarse en el
    // origen de la SPA, aunque fuera un fichero histórico no validado.
    reply.header("Content-Disposition", `attachment; filename="${encodeURIComponent(meta.filename)}"`);
    return reply.sendFile(safe);
  });

  // ETag débil + revalidación para GET de la API: si el cliente repite la
  // petición con If-None-Match y el cuerpo no ha cambiado responde 304 sin
  // payload (ahorro de ancho de banda en redes hospitalarias). Solo aplica a
  // respuestas JSON pequeñas; streams (PDF/CSV) quedan fuera.
  const apiEtag = async (req: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    if (req.method !== "GET" || typeof payload !== "string" || payload.length === 0 || payload.length > 1_000_000) return payload;
    if (!req.url.startsWith("/api/")) return payload;
    const etag = `W/"${createHash("sha1").update(payload).digest("base64url").slice(0, 27)}"`;
    reply.header("ETag", etag);
    reply.header("Cache-Control", "no-cache");
    const inm = req.headers["if-none-match"];
    if (typeof inm === "string" && inm.split(",").some((t) => t.trim() === etag)) {
      reply.code(304);
      return "";
    }
    return payload;
  };
  app.addHook("onSend", apiEtag);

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
  await app.register(pushRoutes);
  await app.register(publicApiRoutes);
  await app.register(integrationRoutes);
  await app.register(centerRoutes);
  await app.register(supplierRoutes);

  // Sonda de salud: ping real a la BD + espacio ocupado por /uploads con
  // caché de 60 s (el healthcheck del balanceador la llama cada 30 s y no
  // conviene recorrer el árbol de adjuntos en cada petición).
  let uploadsCache: { at: number; bytes: number; files: number } | null = null;
  const dirSize = (dir: string): { bytes: number; files: number } => {
    let bytes = 0;
    let files = 0;
    const stack = [dir];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(cur, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) stack.push(full);
        else {
          try {
            bytes += fs.statSync(full).size;
            files += 1;
          } catch {
            /* fichero borrado durante el recorrido */
          }
        }
      }
    }
    return { bytes, files };
  };

  app.get("/api/health", async (_req, reply) => {
    let dbOk = true;
    let dbError: string | undefined;
    try {
      sqlite.prepare("select 1").get();
    } catch (err) {
      dbOk = false;
      dbError = err instanceof Error ? err.message : String(err);
    }

    const nowMs = Date.now();
    if (!uploadsCache || nowMs - uploadsCache.at > 60_000) {
      uploadsCache = { at: nowMs, ...dirSize(uploadsDir) };
    }

    const body = {
      status: dbOk ? "ok" : "degraded",
      time: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      db: { ok: dbOk, ...(dbError ? { error: dbError } : {}) },
      uploads: { bytes: uploadsCache.bytes, files: uploadsCache.files },
      version: process.env.npm_package_version ?? process.env.APP_VERSION ?? null,
    };
    return reply.code(dbOk ? 200 : 503).send(body);
  });

  // ── SPA estática (app de escritorio: API y web en un solo puerto) ──────
  // En el despliegue Docker la SPA la sirve nginx y el API queda detrás. La app
  // de escritorio (modo servidor) necesita un único proceso/origen: se sirve la
  // build de la web desde WEB_DIR y las rutas del router de React se resuelven
  // con index.html. Sin WEB_DIR (Docker/CI) no se registra nada.
  const webDir = process.env.WEB_DIR ? path.resolve(process.env.WEB_DIR) : "";
  const webIndex = webDir ? path.join(webDir, "index.html") : "";
  if (webDir && fs.existsSync(webIndex)) {
    const indexHtml = fs.readFileSync(webIndex);
    await app.register(fastifyStatic, {
      root: webDir,
      prefix: "/",
      index: "index.html",
      // /uploads ya registró sendFile; evitar el decorador duplicado.
      decorateReply: false,
      setHeaders: (reply, filePath) => {
        const name = path.basename(filePath);
        if (name === "index.html" || name === "sw.js" || name === "manifest.webmanifest") {
          reply.header("Cache-Control", "no-cache, must-revalidate");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          reply.header("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    });
    // Fallback del router: cualquier ruta que no sea API/adjunto devuelve la SPA.
    app.setNotFoundHandler((req, reply) => {
      const url = req.raw.url ?? "";
      if (url.startsWith("/api/") || url.startsWith("/uploads/")) {
        return reply.code(404).send({ error: "No encontrado" });
      }
      reply.header("Content-Type", "text/html; charset=utf-8");
      reply.header("Cache-Control", "no-cache, must-revalidate");
      return reply.send(indexHtml);
    });
    app.log.info({ webDir }, "SPA estática servida por el API");
  }

  return app;
}