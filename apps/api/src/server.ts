import "dotenv/config";
import { buildApp } from "./app.ts";
import { startScheduler } from "./lib/scheduler.ts";
import { sqlite } from "./db/client.ts";

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? "0.0.0.0";

// Instalación de escritorio: el sidecar aplica migraciones pendientes al
// arrancar (Docker sigue usando `npm run db:push` antes del servidor).
if (process.env.BIOMED_AUTO_MIGRATE === "1") {
  await import("./db/migrate.ts");
}

const app = await buildApp();

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, "Cerrando servidor de forma ordenada…");
  // Cierre gracefule: terminar peticiones en curso, cerrar Fastify y luego la
  // BD (WAL) para no corromper datos al reiniciar el contenedor.
  const timer = setTimeout(() => {
    app.log.error("Timeout de apagado alcanzado (10 s); forzando salida.");
    process.exit(1);
  }, 10_000);
  timer.unref();
  try {
    await app.close();
    sqlite.close();
    app.log.info("Servidor y base de datos cerrados.");
    process.exit(0);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
// App de escritorio: en Windows no existe SIGTERM real, así que el proceso
// principal pide el cierre ordenado (Fastify + SQLite/WAL) por IPC.
process.on("message", (msg: unknown) => {
  if (msg && typeof msg === "object" && (msg as { type?: string }).type === "shutdown") {
    void shutdown("ipc");
  }
});

try {
  await app.listen({ port: PORT, host: HOST });
  // Tareas programadas: PM vencidos, contratos, repuestos bajo mínimo, calibraciones
  startScheduler();
} catch (err) {
  app.log.error(err);
  process.exit(1);
}