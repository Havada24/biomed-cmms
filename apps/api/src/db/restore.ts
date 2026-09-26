/**
 * Restauración de una copia de seguridad SQLite (data/backups/biomed-*.db).
 *
 * Uso:
 *   npm run db:restore              → restaura la copia más reciente (pide confirmación)
 *   npm run db:restore -- --file biomed-2026-09-26-02-00-00.db
 *   npm run db:restore -- --yes     → sin confirmación (scripts / cron)
 *
 * ⚠️ Detén el servicio (API) antes de restaurar para evitar pérdida de datos:
 *   el servidor mantiene la BD abierta y podría sobrescribir los cambios.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import Database from "better-sqlite3";

const dataDir = path.resolve(process.cwd(), "data");
const backupsDir = path.join(dataDir, "backups");
const destPath = path.join(dataDir, "biomed.db");

const argIdx = process.argv.indexOf("--file");
const named = argIdx !== -1 ? process.argv[argIdx + 1] : undefined;
const yes = process.argv.includes("--yes");

let srcPath: string;
let label: string;
if (named) {
  srcPath = path.join(backupsDir, named);
  label = named;
  if (!fs.existsSync(srcPath)) {
    console.error(`No existe ${srcPath}`);
    process.exit(1);
  }
} else {
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.startsWith("biomed-") && f.endsWith(".db"))
    .sort((a, b) => fs.statSync(path.join(backupsDir, a)).mtimeMs - fs.statSync(path.join(backupsDir, b)).mtimeMs);
  if (!files.length) {
    console.error(`No hay copias de seguridad en ${backupsDir}. Ejecuta primero npm run db:backup.`);
    process.exit(1);
  }
  srcPath = path.join(backupsDir, files[files.length - 1]);
  label = files[files.length - 1];
}

// Validación básica: debe ser un archivo SQLite real
const header = fs.readFileSync(srcPath).subarray(0, 15).toString("latin1");
if (header !== "SQLite format 3") {
  console.error(`${label} no tiene cabecera SQLite válida. ¿Es un backup de biomed.db?`);
  process.exit(1);
}

if (!yes) {
  const rl = readline.createInterface({ input, output });
  const ans = await rl.question(
    `¿Restaurar "${label}" sobre data/biomed.db?\nSe perderán los cambios posteriores a esa copia. [s/N] `
  );
  rl.close();
  if (!/^s(í|i)?$/i.test(ans.trim())) {
    console.log("Restauración cancelada.");
    process.exit(0);
  }
}

// Dejar la BD actual en un estado consistente antes de sobrescribir
try {
  if (fs.existsSync(destPath)) {
    const live = new Database(destPath);
    live.pragma("wal_checkpoint(TRUNCATE)");
    live.close();
  }
} catch (err) {
  console.warn(`Aviso: no se pudo hacer checkpoint de la BD actual (${(err as Error).message}).`);
}
for (const suf of ["-wal", "-shm"]) {
  const f = destPath + suf;
  if (fs.existsSync(f)) fs.rmSync(f, { force: true });
}

fs.copyFileSync(srcPath, destPath);

// Verificación posterior
const check = new Database(destPath, { readonly: true });
const integrity = check.pragma("integrity_check", { simple: true }) as string;
const rows = check.prepare("SELECT count(*) AS n FROM sqlite_master").get() as { n: number };
check.close();

if (integrity !== "ok") {
  console.error(`❌ La BD restaurada no pasó el integrity check (${integrity}). No uses esta copia.`);
  process.exit(1);
}
const sizeBytes = fs.statSync(destPath).size;
console.log(`✅ Restaurada: ${label} → data/biomed.db`);
console.log(`   Integrity check: ok · objetos: ${rows.n} · tamaño: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB`);