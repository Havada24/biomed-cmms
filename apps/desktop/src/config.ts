import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

export type Mode = "server" | "client";

export interface ClientProfile {
  id: string;
  name: string;
  url: string;
}

export interface DesktopConfig {
  version: number;
  mode: Mode | null;
  server: { port: number; host: string };
  client: { profiles: ClientProfile[]; activeId: string | null };
  /** Secreto JWT propio de esta instalación (se genera en el primer arranque). */
  jwtSecret: string;
  autoStart: boolean;
}

const DEFAULTS: DesktopConfig = {
  version: 1,
  mode: null,
  server: { port: 4000, host: "0.0.0.0" },
  client: { profiles: [], activeId: null },
  jwtSecret: "",
  autoStart: false,
};

let cached: DesktopConfig | null = null;

export function configPath(): string {
  return path.join(app.getPath("userData"), "config.json");
}

function cloneDefaults(): DesktopConfig {
  return {
    ...DEFAULTS,
    server: { ...DEFAULTS.server },
    client: { profiles: [], activeId: null },
  };
}

export function loadConfig(): DesktopConfig {
  if (cached) return cached;
  const cfg = cloneDefaults();
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), "utf8")) as Partial<DesktopConfig>;
    Object.assign(cfg, raw);
    cfg.server = { ...DEFAULTS.server, ...(raw.server ?? {}) };
    cfg.client = { ...DEFAULTS.client, ...(raw.client ?? {}) };
    cfg.client.profiles = Array.isArray(raw.client?.profiles) ? raw.client.profiles : [];
  } catch {
    /* primer arranque: se usan los valores por defecto */
  }
  if (!cfg.jwtSecret) {
    cfg.jwtSecret = crypto.randomBytes(32).toString("hex");
    saveConfig(cfg);
  }
  cached = cfg;
  return cfg;
}

export function saveConfig(cfg: DesktopConfig): void {
  cached = cfg;
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), "utf8");
}

export function updateConfig(patch: Partial<DesktopConfig>): DesktopConfig {
  const cfg = loadConfig();
  const next: DesktopConfig = {
    ...cfg,
    ...patch,
    server: { ...cfg.server, ...(patch.server ?? {}) },
    client: { ...cfg.client, ...(patch.client ?? {}) },
  };
  saveConfig(next);
  return next;
}

/** Carpeta de datos (SQLite + adjuntos + backups) de esta instalación. */
export function dataDir(): string {
  const dir = path.join(app.getPath("userData"), "data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function logsDir(): string {
  const dir = path.join(app.getPath("userData"), "logs");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** ¿Ya existe una base de datos? (para pedir el primer administrador solo la primera vez) */
export function hasDatabase(): boolean {
  return fs.existsSync(path.join(dataDir(), "biomed.db"));
}

export function activeClientUrl(): string | null {
  const cfg = loadConfig();
  const profile = cfg.client.profiles.find((p) => p.id === cfg.client.activeId) ?? cfg.client.profiles[0];
  return profile?.url ?? null;
}
