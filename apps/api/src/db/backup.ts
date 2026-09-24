/**
 * Copia de seguridad de la base SQLite (data/biomed.db).
 *
 * Uso:             npm run db:backup
 * Salida:          data/backups/biomed-YYYY-MM-DD-HH-MM-SS.db
 * Retención:       las 14 copias más recientes (rotación automática)
 *
 * Programa con cron o systemd (RD 1616/2009 · conservación de registros):
 *   0 2 * * * cd /ruta/biomed-cmms && npm run db:backup >> /var/log/biomed-backup.log 2>&1
 *
 * La copia usa la API de backup online de SQLite (consistente incluso con WAL).
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const dataDir = path.resolve(process.cwd(), "data");
const srcPath = path.join(dataDir, "biomed.db");
const backupsDir = path.join(dataDir, "backups");
const RETENTION = 14;

if (!fs.existsSync(srcPath)) {
  console.error(`No existe ${srcPath}. Ejecuta primero npm run db:seed.`);
  process.exit(1);
}
fs.mkdirSync(backupsDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dest = path.join(backupsDir, `biomed-${stamp}.db`);

const src = new Database(srcPath, { readonly: true });
try {
  await src.backup(dest);
} finally {
  src.close();
}

// Rotación: conservar solo las RETENTION más recientes
const files = fs.readdirSync(backupsDir).filter((f) => f.startsWith("biomed-") && f.endsWith(".db")).sort();
while (files.length > RETENTION) {
  const oldest = files.shift()!;
  fs.unlinkSync(path.join(backupsDir, oldest));
  console.log(`Rotación: eliminada copia antigua ${oldest}`);
}

const sizeBytes = fs.statSync(dest).size;
console.log(`✅ Copia de seguridad creada: ${dest}`);
console.log(`   Tamaño: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB · copias conservadas: ${Math.min(files.length, RETENTION)}`);