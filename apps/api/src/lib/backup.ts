import fs from "node:fs";
import path from "node:path";
import { sqlite } from "../db/client.ts";

const BACKUP_DIR = path.join(process.cwd(), "data", "backups");
const RETENTION_MS = 7 * 24 * 3600 * 1000; // 7 días

/**
 * Copia de seguridad de la BD SQLite (API de better-sqlite3, segura en WAL)
 * con retención de 7 días. Devuelve la ruta y el tamaño del backup creado.
 */
export async function backupDatabase(): Promise<{ path: string; size: number }> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(BACKUP_DIR, `biomed-backup-${stamp}.db`);

  await sqlite.backup(file);

  // Retención: elimina backups antiguos
  for (const f of fs.readdirSync(BACKUP_DIR)) {
    const p = path.join(BACKUP_DIR, f);
    try {
      const st = fs.statSync(p);
      if (st.isFile() && f.endsWith(".db") && Date.now() - st.mtimeMs > RETENTION_MS) {
        fs.unlinkSync(p);
      }
    } catch {
      /* ignorar */
    }
  }

  return { path: file, size: fs.statSync(file).size };
}

export const backupsDir = BACKUP_DIR;