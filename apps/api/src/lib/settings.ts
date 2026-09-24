import { eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { appSettings } from "../db/schema.ts";
import { centerSettingsSchema, defaultCenterSettings } from "@biomed/shared";
import type { CenterSettings } from "@biomed/shared";

/** Lectura genérica de una clave de configuración (app_settings). */
export function getSetting(key: string): string | null {
  const row = db.select().from(appSettings).where(eq(appSettings.key, key)).get();
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } })
    .run();
}

/** Datos del centro sanitario que aparecen en cabeceras de documentos PDF. */
export function getCenterSettings(): CenterSettings {
  const raw = getSetting("center");
  if (!raw) return { ...defaultCenterSettings };
  const parsed = centerSettingsSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : { ...defaultCenterSettings };
}

export function saveCenterSettings(center: CenterSettings): void {
  setSetting("center", JSON.stringify(center));
}

/** Flags booleanos configurables (p. ej. requerirChecklistCierre). */
export function getFlag(key: string, fallback = false): boolean {
  const raw = getSetting(key);
  return raw == null ? fallback : raw === "true";
}

export function setFlag(key: string, value: boolean): void {
  setSetting(key, String(value));
}