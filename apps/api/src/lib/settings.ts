import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { appSettings } from "../db/schema.ts";
import { centerSettingsSchema, defaultCenterSettings } from "@biomed/shared";
import type { CenterSettings } from "@biomed/shared";

/**
 * Lectura genérica de una clave de configuración (app_settings).
 * Desde la tanda 5 (multi-centro) `app_settings` tiene clave compuesta
 * (key, center_id): cada centro guarda sus propios ajustes. `centerId`
 * nulo consulta solo por clave (cualquier centro, para flags compartidos
 * o lecturas previas a tener un centro).
 */
export function getSetting(key: string, centerId?: number | null): string | null {
  const conds = [eq(appSettings.key, key)];
  if (centerId != null) conds.push(eq(appSettings.centerId, centerId));
  const row = db.select().from(appSettings).where(and(...conds)).get();
  return row?.value ?? null;
}

export function setSetting(key: string, value: string, centerId?: number | null): void {
  const cid = centerId ?? 1;
  db.insert(appSettings)
    .values({ key, centerId: cid, value })
    .onConflictDoUpdate({ target: [appSettings.key, appSettings.centerId], set: { value } })
    .run();
}

/** Datos del centro sanitario que aparecen en cabeceras de documentos PDF. */
export function getCenterSettings(centerId?: number | null): CenterSettings {
  const raw = getSetting("center", centerId ?? null);
  if (!raw) return { ...defaultCenterSettings };
  const parsed = centerSettingsSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : { ...defaultCenterSettings };
}

export function saveCenterSettings(center: CenterSettings, centerId?: number | null): void {
  setSetting("center", JSON.stringify(center), centerId);
}

/** Flags booleanos configurables (p. ej. requerirChecklistCierre). */
export function getFlag(key: string, fallback = false, centerId?: number | null): boolean {
  const raw = getSetting(key, centerId ?? null);
  return raw == null ? fallback : raw === "true";
}

export function setFlag(key: string, value: boolean, centerId?: number | null): void {
  setSetting(key, String(value), centerId);
}