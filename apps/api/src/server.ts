import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";

import { authRoutes } from "./routes/auth.ts";
import { equipmentRoutes } from "./routes/equipment.ts";
import { workOrderRoutes } from "./routes/work-orders.ts";
import { pmRoutes } from "./routes/pm.ts";
import { requestRoutes } from "./routes/requests.ts";
import { testRoutes } from "./routes/tests.ts";
import { dashboardRoutes } from "./routes/dashboard.ts";
import { calibrationRoutes } from "./routes/calibration.ts";

const app = Fastify({ logger: true });

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? "0.0.0.0";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-me-in-production";

await app.register(cors, { origin: true });
await app.register(jwt, { secret: JWT_SECRET });

await app.register(authRoutes);
await app.register(equipmentRoutes);
await app.register(workOrderRoutes);
await app.register(pmRoutes);
await app.register(requestRoutes);
await app.register(testRoutes);
await app.register(dashboardRoutes);
await app.register(calibrationRoutes);

app.get("/api/health", async () => ({ status: "ok", time: new Date().toISOString() }));

try {
  await app.listen({ port: PORT, host: HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}