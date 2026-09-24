import { useEffect, useState } from "react";
import { getToken } from "../api";

/**
 * Resuelve un fichero protegido de /uploads/ a una URL blob descargada con el
 * token de sesión (Authorization). La URL se revoca al desmontar el componente.
 */
export function useAuthFileUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let revoked: string | null = null;
    if (!path) {
      setUrl(null);
      return;
    }
    (async () => {
      try {
        const token = getToken();
        const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) throw new Error("no-auth");
        const blob = await res.blob();
        if (!alive) return;
        revoked = URL.createObjectURL(blob);
        setUrl(revoked);
      } catch {
        /* 401 / 404: se queda sin URL */
      }
    })();
    return () => {
      alive = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [path]);
  return url;
}