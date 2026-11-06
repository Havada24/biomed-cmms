/**
 * Prepara los recursos que se empaquetan con la app de escritorio:
 *   resources/api   → API Fastify compilado a un único .mjs + módulos nativos
 *   resources/web   → build de la SPA (la sirve el propio API en modo servidor)
 *   resources/node  → node.exe (runtime del sidecar, misma versión que compiló la BD)
 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const repoRoot = path.resolve(appDir, "..", "..");
const resources = path.join(appDir, "resources");
const apiOut = path.join(resources, "api");
const webOut = path.join(resources, "web");
const nodeOut = path.join(resources, "node");

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor !== 22) {
  console.error(
    `\n[desktop] Se requiere Node 22 para empaquetar (detectado ${process.versions.node}).\n` +
      `  better-sqlite3 está compilado para el ABI de Node 22 y el sidecar usa ese mismo runtime.\n` +
      `  Usa: C:\\Users\\Inux\\AppData\\Local\\Programs\\nodejs22\\node.exe\n`
  );
  process.exit(1);
}

fs.rmSync(apiOut, { recursive: true, force: true });
fs.rmSync(webOut, { recursive: true, force: true });
fs.mkdirSync(apiOut, { recursive: true });
fs.mkdirSync(nodeOut, { recursive: true });

console.log("[desktop] Compilando API (esbuild → server.mjs)…");
await build({
  entryPoints: [path.join(repoRoot, "apps", "api", "src", "server.ts")],
  outfile: path.join(apiOut, "server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // Módulo nativo: se copia tal cual (no se puede empaquetar en el bundle).
  external: ["better-sqlite3"],
  // Las dependencias CJS (dotenv, fastify, …) llaman a require() en runtime;
  // en un bundle ESM hace falta un createRequire real.
  banner: {
    js: "import { createRequire as __biomedCreateRequire } from 'node:module';\nconst require = __biomedCreateRequire(import.meta.url);",
  },
  legalComments: "none",
  logLevel: "info",
});

// CLI de alta del primer administrador (mismo runtime y módulos nativos).
console.log("[desktop] Compilando alta de administrador (admin.mjs)…");
await build({
  entryPoints: [path.join(repoRoot, "apps", "api", "src", "db", "admin-cli.ts")],
  outfile: path.join(apiOut, "admin.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["better-sqlite3"],
  banner: {
    js: "import { createRequire as __biomedCreateRequire } from 'node:module';\nconst require = __biomedCreateRequire(import.meta.url);",
  },
  legalComments: "none",
  logLevel: "info",
});

fs.writeFileSync(
  path.join(apiOut, "package.json"),
  JSON.stringify({ name: "biomed-api-runtime", version: "0.1.0", private: true, type: "module" }, null, 2)
);

console.log("[desktop] Copiando módulos nativos…");
const nativeModules = ["better-sqlite3", "bindings", "file-uri-to-path"];
for (const mod of nativeModules) {
  const from = path.join(repoRoot, "node_modules", mod);
  if (!fs.existsSync(from)) {
    console.error(`[desktop] Falta node_modules/${mod}. Ejecuta 'npm install' en la raíz.`);
    process.exit(1);
  }
  fs.cpSync(from, path.join(apiOut, "node_modules", mod), { recursive: true, dereference: true });
}
const binary = path.join(apiOut, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node");
if (!fs.existsSync(binary)) {
  console.error("[desktop] No se encontró better_sqlite3.node compilado para Node 22. Ejecuta 'npm rebuild better-sqlite3'.");
  process.exit(1);
}

console.log("[desktop] Copiando SPA (apps/web/dist → resources/web)…");
const webDist = path.join(repoRoot, "apps", "web", "dist");
if (!fs.existsSync(path.join(webDist, "index.html"))) {
  console.error("[desktop] Falta apps/web/dist. Ejecuta 'npm run build -w @biomed/web' antes.");
  process.exit(1);
}
fs.cpSync(webDist, webOut, { recursive: true, dereference: true });

console.log("[desktop] Copiando icono…");
fs.copyFileSync(
  path.join(repoRoot, "apps", "web", "public", "icons", "icon-192.png"),
  path.join(appDir, "renderer", "icon.png")
);

console.log("[desktop] Copiando runtime Node 22 (node.exe)…");
const nodeExe = path.join(nodeOut, process.platform === "win32" ? "node.exe" : "node");
if (!fs.existsSync(nodeExe) || fs.statSync(nodeExe).size !== fs.statSync(process.execPath).size) {
  fs.copyFileSync(process.execPath, nodeExe);
}

console.log("[desktop] Recursos listos en apps/desktop/resources");
