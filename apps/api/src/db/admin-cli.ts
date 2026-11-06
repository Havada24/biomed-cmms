/**
 * Crea el centro y el primer administrador de una instalación nueva (app de
 * escritorio).
 *
 * No se expone como endpoint HTTP: el proceso principal de Electron lo ejecuta
 * con el servidor parado, así que no hay carrera posible por la primera cuenta.
 * Si ya existe cualquier usuario no hace nada (código 3), de modo que es seguro
 * reintentarlo.
 *
 * Variables: ADMIN_NAME, ADMIN_USERNAME, ADMIN_EMAIL (opcional), ADMIN_PASSWORD,
 *            CENTER_NAME, CENTER_CODE (opcional), BIOMED_DATA_DIR.
 */
import bcrypt from "bcryptjs";
import { sqlite } from "./client.ts";
import "./migrate.ts"; // aplica migraciones pendientes antes de escribir

const username = (process.env.ADMIN_USERNAME ?? "").trim().toLowerCase();
const emailInput = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? "";
const name = (process.env.ADMIN_NAME ?? "").trim() || "Administrador";
const centerName = (process.env.CENTER_NAME ?? "").trim() || "Centro principal";
const centerCodeInput = (process.env.CENTER_CODE ?? "").trim().toLowerCase();

if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
  console.error("ADMIN_USERNAME no válido (3-32 caracteres: letras, números, punto, guion o guion bajo)");
  process.exit(2);
}
if (password.length < 8) {
  console.error("La contraseña debe tener al menos 8 caracteres");
  process.exit(2);
}
if (centerName.length < 2 || centerName.length > 120) {
  console.error("CENTER_NAME debe tener entre 2 y 120 caracteres");
  process.exit(2);
}
const email = emailInput || `${username}@biomed.local`;
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error("ADMIN_EMAIL no válido");
  process.exit(2);
}

const row = sqlite.prepare("SELECT COUNT(*) AS total FROM users").get() as { total: number };
if (row.total > 0) {
  console.error("Ya existen usuarios en esta instalación");
  process.exit(3);
}

/** Código de centro legible y único (slug del nombre). */
function slug(value: string): string {
  const cleaned = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned.length >= 2 ? cleaned : "centro";
}

let code = /^[a-z0-9_-]{2,40}$/.test(centerCodeInput) ? centerCodeInput : slug(centerName);
let suffix = 1;
while (sqlite.prepare("SELECT id FROM centers WHERE code = ? AND id <> 1").get(code)) {
  code = `${code.slice(0, 36)}-${++suffix}`;
}

const createdAt = new Date().toISOString();
const base = sqlite.prepare("SELECT id FROM centers WHERE id = 1").get() as { id: number } | undefined;
if (base) {
  sqlite.prepare("UPDATE centers SET name = ?, code = ?, active = 1 WHERE id = 1").run(centerName, code);
} else {
  sqlite
    .prepare("INSERT INTO centers (id, name, code, active, created_at) VALUES (1, ?, ?, 1, ?)")
    .run(centerName, code, createdAt);
}

// Ajustes de cabecera del centro (nombre visible en la barra lateral y PDF).
const previous = sqlite
  .prepare("SELECT value FROM app_settings WHERE key = 'center' AND center_id = 1")
  .get() as { value: string } | undefined;
let centerSettings: Record<string, unknown> = {
  hospitalName: centerName,
  hospitalSubtitle: "Unidad de electromedicina",
  regNumber: "",
  techManager: name,
  logo: "",
};
if (previous?.value) {
  try {
    const parsed = JSON.parse(previous.value) as Record<string, unknown>;
    centerSettings = { ...centerSettings, ...parsed, hospitalName: centerName };
    if (!centerSettings.techManager) centerSettings.techManager = name;
  } catch {
    /* valor corrupto: se reemplaza por el nuevo */
  }
}
sqlite
  .prepare(
    `INSERT INTO app_settings (key, center_id, value) VALUES ('center', 1, ?)
     ON CONFLICT(key, center_id) DO UPDATE SET value = excluded.value`
  )
  .run(JSON.stringify(centerSettings));

const hash = bcrypt.hashSync(password, 10);
sqlite
  .prepare(
    `INSERT INTO users (name, username, email, password_hash, role, active, token_version, created_at, superadmin, center_id)
     VALUES (?, ?, ?, ?, 'admin', 1, 0, ?, 1, 1)`
  )
  .run(name, username, email, hash, createdAt);

sqlite.close();
process.stdout.write(
  JSON.stringify({ ok: true, username, email, name, center: { id: 1, name: centerName, code } }) + "\n"
);
