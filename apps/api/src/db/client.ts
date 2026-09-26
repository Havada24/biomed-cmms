import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.ts";

// BIOMED_DATA_DIR permite aislar la BD (tests, contenedores, backups).
const dataDir = process.env.BIOMED_DATA_DIR
  ? path.resolve(process.env.BIOMED_DATA_DIR)
  : path.resolve(process.cwd(), "data");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

// Conexión compartida SQLite
export const sqlite = new Database(path.join(dataDir, "biomed.db"));
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema });

export const now = () => new Date().toISOString();

export function addDays(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export type Db = typeof db;