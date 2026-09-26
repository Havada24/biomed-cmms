import "dotenv/config";
import { buildApp } from "./app.ts";
import { startScheduler } from "./lib/scheduler.ts";

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? "0.0.0.0";

const app = await buildApp();

try {
  await app.listen({ port: PORT, host: HOST });
  // Tareas programadas: PM vencidos, contratos, repuestos bajo mínimo, calibraciones
  startScheduler();
} catch (err) {
  app.log.error(err);
  process.exit(1);
}