import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { app } from "electron";
import { dataDir, loadConfig, logsDir } from "./config";

export type ServerState = "stopped" | "starting" | "ready" | "error";

export interface ServerStatus {
  state: ServerState;
  port: number | null;
  url?: string;
  lanUrl?: string;
  error?: string;
  pid?: number;
}

let child: ChildProcess | null = null;
let stopping = false;
let status: ServerStatus = { state: "stopped", port: null };
const listeners = new Set<(s: ServerStatus) => void>();

/** Raíz de recursos: empaquetado (`resources`) o `apps/desktop/resources` en desarrollo. */
export function resourcesRoot(): string {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), "resources");
}

export function onServerStatus(cb: (s: ServerStatus) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function setStatus(next: ServerStatus): void {
  status = next;
  for (const cb of listeners) {
    try {
      cb(status);
    } catch {
      /* un consumidor roto no debe tumbar el gestor */
    }
  }
}

export function serverStatus(): ServerStatus {
  return status;
}

function logLine(text: string): void {
  try {
    const file = path.join(logsDir(), "server.log");
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${text}\n`, "utf8");
  } catch {
    /* sin logs no se bloquea el arranque */
  }
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "0.0.0.0");
  });
}

/** Primer puerto libre a partir del preferido (4000, 4001, …). */
export async function findFreePort(preferred: number): Promise<number> {
  for (let port = preferred; port <= preferred + 30; port += 1) {
    if (await isPortFree(port)) return port;
  }
  return 0;
}

export function lanAddress(): string {
  const ifaces = os.networkInterfaces();
  const candidates: string[] = [];
  for (const list of Object.values(ifaces)) {
    for (const addr of list ?? []) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      candidates.push(addr.address);
    }
  }
  const preferred = candidates.find((ip) => /^192\.168\./.test(ip) || /^10\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip));
  return preferred ?? candidates[0] ?? "127.0.0.1";
}

async function waitForHealth(port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) return true;
    } catch {
      /* aún arrancando */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

export function nodeBinary(): string {
  return path.join(resourcesRoot(), "node", process.platform === "win32" ? "node.exe" : "node");
}

export function serverEntry(): string {
  return path.join(resourcesRoot(), "api", "server.mjs");
}

export function webRoot(): string {
  return path.join(resourcesRoot(), "web");
}

export interface AdminInput {
  name?: string;
  username: string;
  email?: string;
  password: string;
  /** Nombre del hospital o centro de salud que se crea en el primer arranque. */
  centerName: string;
  centerCode?: string;
}

export interface AdminResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

/**
 * Crea el primer administrador antes de arrancar el servidor. Si ya hay
 * usuarios (código 3) se considera correcto: solo es un alta inicial.
 */
export async function createInitialAdmin(input: AdminInput): Promise<AdminResult> {
  const nodeExe = nodeBinary();
  const script = path.join(resourcesRoot(), "api", "admin.mjs");
  if (!fs.existsSync(script)) return { ok: false, error: "Falta resources/api/admin.mjs (ejecuta `npm run build`)." };
  return new Promise((resolve) => {
    const proc = spawn(nodeExe, [script], {
      cwd: path.dirname(script),
      env: {
        ...process.env,
        NODE_ENV: "production",
        BIOMED_DATA_DIR: dataDir(),
        ADMIN_NAME: input.name ?? "",
        ADMIN_USERNAME: input.username,
        ADMIN_EMAIL: input.email ?? "",
        ADMIN_PASSWORD: input.password,
        CENTER_NAME: input.centerName,
        CENTER_CODE: input.centerCode ?? "",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stderr = "";
    proc.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    proc.on("error", (err) => resolve({ ok: false, error: err.message }));
    proc.on("exit", (code) => {
      if (code === 0) resolve({ ok: true });
      else if (code === 3) resolve({ ok: true, skipped: true });
      else resolve({ ok: false, error: stderr.trim() || `El alta del administrador falló (código ${code}).` });
    });
  });
}

/** Arranca el API (sidecar Node) y espera a que /api/health responda. */
export async function startServer(preferredPort?: number): Promise<ServerStatus> {
  await stopServer();
  const cfg = loadConfig();
  const nodeExe = nodeBinary();
  const entry = serverEntry();
  const web = webRoot();

  if (!fs.existsSync(entry)) {
    setStatus({ state: "error", port: null, error: "Falta el API empaquetado (resources/api/server.mjs). Ejecuta `npm run build`." });
    return status;
  }
  if (!fs.existsSync(nodeExe)) {
    setStatus({ state: "error", port: null, error: "Falta el runtime Node empaquetado (resources/node/node.exe). Ejecuta `npm run build`." });
    return status;
  }

  const port = preferredPort ?? (await findFreePort(cfg.server.port));
  if (!port) {
    setStatus({ state: "error", port: null, error: "No hay ningún puerto libre entre 4000 y 4030." });
    return status;
  }

  const env = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    HOST: cfg.server.host || "0.0.0.0",
    JWT_SECRET: cfg.jwtSecret,
    BIOMED_DATA_DIR: dataDir(),
    WEB_DIR: fs.existsSync(path.join(web, "index.html")) ? web : "",
    APP_VERSION: app.getVersion(),
    TRUST_PROXY: "0",
    BIOMED_AUTO_MIGRATE: "1",
  };

  logLine(`Arrancando servidor en :${port} (datos: ${env.BIOMED_DATA_DIR})`);
  const proc = spawn(nodeExe, [entry], {
    cwd: path.dirname(entry),
    env,
    // 'ipc' permite pedir un cierre ordenado (cerrar SQLite/WAL) sin matar el proceso.
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    windowsHide: true,
  });
  child = proc;

  proc.stdout?.on("data", (chunk: Buffer) => logLine(`[out] ${chunk.toString().trimEnd()}`));
  proc.stderr?.on("data", (chunk: Buffer) => logLine(`[err] ${chunk.toString().trimEnd()}`));
  proc.on("error", (err) => logLine(`[spawn] ${err.message}`));
  proc.on("exit", (code, signal) => {
    logLine(`Servidor terminado (code=${code ?? "null"}, signal=${signal ?? "null"})`);
    if (child === proc) child = null;
    if (!stopping && status.state !== "error") {
      setStatus({ state: "error", port, error: `El servidor se detuvo inesperadamente (código ${code ?? signal ?? "?"}).` });
    }
  });

  const url = `http://127.0.0.1:${port}`;
  setStatus({ state: "starting", port, url, lanUrl: `http://${lanAddress()}:${port}`, pid: proc.pid });

  const healthy = await waitForHealth(port, 30_000);
  if (!healthy) {
    // No dejar un sidecar a medio arrancar escuchando en segundo plano.
    setStatus({ state: "error", port, url, error: "El servidor no respondió a tiempo. Revisa logs/server.log." });
    try {
      proc.kill();
    } catch {
      /* ya terminó */
    }
    if (child === proc) child = null;
    return status;
  }

  const lanUrl = `http://${lanAddress()}:${port}`;
  logLine(`Servidor listo: ${url} · red local: ${lanUrl}`);
  setStatus({ state: "ready", port, url, lanUrl, pid: proc.pid });
  return status;
}

/** Pide al sidecar un cierre ordenado y, si no responde en 6 s, lo fuerza. */
export async function stopServer(): Promise<void> {
  const proc = child;
  if (!proc) {
    setStatus({ state: "stopped", port: null });
    return;
  }
  stopping = true;
  child = null;
  await new Promise<void>((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      resolve();
    };
    proc.once("exit", finish);
    try {
      proc.send?.({ type: "shutdown" });
    } catch {
      try {
        proc.kill();
      } catch {
        /* ya terminó */
      }
    }
    setTimeout(() => {
      try {
        proc.kill();
      } catch {
        /* ya terminó */
      }
      finish();
    }, 6000).unref?.();
  });
  stopping = false;
  logLine("Servidor detenido");
  setStatus({ state: "stopped", port: null });
}

export interface ConnectionTest {
  ok: boolean;
  url?: string;
  version?: string | null;
  error?: string;
}

export function normalizeServerUrl(input: string): string {
  let raw = input.trim();
  if (!raw) throw new Error("Introduce la dirección del servidor");
  if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`;
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("La dirección debe empezar por http:// o https://");
  }
  return parsed.toString().replace(/\/+$/, "");
}

/** Comprueba que una URL apunta a un Biomed CMMS accesible. */
export async function testConnection(input: string): Promise<ConnectionTest> {
  let base: string;
  try {
    base = normalizeServerUrl(input);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Dirección no válida" };
  }
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return { ok: false, url: base, error: `El servidor respondió ${res.status}` };
    const body = (await res.json()) as { status?: string; version?: string | null; db?: { ok?: boolean } };
    if (body.status !== "ok" || body.db?.ok === false) {
      return { ok: false, url: base, error: "El servidor está en marcha pero su base de datos no responde" };
    }
    return { ok: true, url: base, version: body.version ?? null };
  } catch {
    return { ok: false, url: base, error: "No se pudo conectar. Comprueba la IP, el puerto y el firewall." };
  }
}
