/**
 * Aislamiento del entorno de tests ANTES de que se cargue cualquier módulo
 * de la app (los imports estáticos del fichero de test se evaluarían antes
 * que las asignaciones del propio fichero). Vitest ejecuta los setupFiles
 * antes de importar los ficheros de test.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "biomed-test-"));
process.env.BIOMED_DATA_DIR = dir;
process.env.JWT_SECRET = "test-secret-0123456789abcdef";
process.env.NODE_ENV = "test";