const TOKEN_KEY = "biomed.token";
const CENTER_KEY = "biomed.center";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

/**
 * Se publica al cambiar el centro activo para que las pantallas que dependen de
 * él (p. ej. Configuración) se recarguen aunque el cambio se haga en otra parte
 * del árbol (selector de la barra lateral, "Trabajar aquí").
 */
export const CENTER_CHANGED_EVENT = "biomed:center-changed";

/** Centro efectivo elegido por un superadministrador (X-Centro). */
export function getCenterId(): number | null {
  const v = localStorage.getItem(CENTER_KEY);
  return v && /^\d+$/.test(v) ? Number(v) : null;
}
export function setCenterId(id: number | null) {
  if (id == null) localStorage.removeItem(CENTER_KEY);
  else localStorage.setItem(CENTER_KEY, String(id));
  window.dispatchEvent(new Event(CENTER_CHANGED_EVENT));
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function centerHeaders(): Record<string, string> {
  const c = getCenterId();
  return c == null ? {} : { "X-Centro": String(c) };
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(path, {
    ...options,
    headers: {
      // Solo se declara JSON si de verdad se envía body: Fastify rechaza con 400
      // un POST sin cuerpo si el content-type dice application/json.
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...centerHeaders(),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const apiGet = <T,>(path: string) => api<T>(path);
export const apiPost = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const apiPut = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "PUT", body: JSON.stringify(body ?? {}) });
export const apiPatch = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) });
export const apiDelete = <T,>(path: string) => api<T>(path, { method: "DELETE" });

/** Subida multipart (adjuntos): no fija Content-Type, el navegador añade el boundary. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const token = getToken();
  const res = await fetch(path, {
    method: "POST",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...centerHeaders() },
    body: form,
  });
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

/** Descarga de un fichero protegido (/uploads/…) enviando el token; dispara la descarga. */
export async function downloadApiFile(path: string, filename?: string): Promise<void> {
  const token = getToken();
  const res = await fetch(path, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...centerHeaders() } });
  if (!res.ok) throw new Error("No se pudo descargar el archivo");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename ?? path.split("/").pop() ?? "archivo";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}