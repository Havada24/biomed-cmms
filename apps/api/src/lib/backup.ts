import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { sqlite } from "../db/client.ts";

// Respeta BIOMED_DATA_DIR (tests y contenedores) para no escribir en el cwd.
const BACKUP_DIR = path.join(
  process.env.BIOMED_DATA_DIR ? path.resolve(process.env.BIOMED_DATA_DIR) : path.resolve(process.cwd(), "data"),
  "backups"
);
const RETENTION_MS = 7 * 24 * 3600 * 1000; // 7 días

/**
 * Verifica la integridad de una copia de seguridad abriéndola en modo
 * solo-lectura: integrity_check de SQLite + recuento de objetos del esquema.
 * Es el mismo criterio que usa db/restore.ts antes de sobrescribir la BD viva.
 */
export function verifyBackup(filePath: string): { ok: boolean; integrity: string; objects: number } {
  const check = new Database(filePath, { readonly: true });
  try {
    const integrity = check.pragma("integrity_check", { simple: true }) as string;
    check.pragma("quick_check");
    const objects = (check.prepare("SELECT count(*) AS n FROM sqlite_master").get() as { n: number }).n;
    return { ok: integrity === "ok", integrity, objects };
  } finally {
    check.close();
  }
}

/**
 * Copia de seguridad de la BD SQLite (API de better-sqlite3, segura en WAL)
 * con retención de 7 días. Tras crearla la verifica (integridad + esquema);
 * una copia corrupta se elimina y se lanza error. Devuelve la ruta, el tamaño
 * y el resultado de la verificación.
 */
export async function backupDatabase(): Promise<{ path: string; size: number; verified: boolean; integrity: string; objects: number }> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(BACKUP_DIR, `biomed-backup-${stamp}.db`);

  await sqlite.backup(file);

  // Retención: elimina backups antiguos (y sus artefactos WAL/SHM huérfanos)
  const nowMs = Date.now();
  for (const f of fs.readdirSync(BACKUP_DIR)) {
    const p = path.join(BACKUP_DIR, f);
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      // Limpia los ficheros auxiliares de WAL cuya copia base ya no existe o es antigua
      const isSidecar = /-wal$|-shm$/.test(f);
      const base = f.replace(/-wal$|-shm$/, "");
      if (isSidecar) {
        const basePath = path.join(BACKUP_DIR, base);
        if (!fs.existsSync(basePath) || nowMs - fs.statSync(basePath).mtimeMs > RETENTION_MS) {
          fs.unlinkSync(p);
        }
        continue;
      }
      if (f.endsWith(".db") && nowMs - st.mtimeMs > RETENTION_MS) {
        fs.unlinkSync(p);
      }
    } catch {
      /* ignorar */
    }
  }

  const size = fs.statSync(file).size;
  const check = verifyBackup(file);
  if (!check.ok) {
    fs.unlinkSync(file);
    throw new Error(`El backup no pasó la verificación de integridad (${check.integrity}) y se ha descartado`);
  }
  return { path: file, size, verified: check.ok, integrity: check.integrity, objects: check.objects };
}

export const backupsDir = BACKUP_DIR;