import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

/**
 * Aviso de modo sin conexión: la SPA funciona con el shell precachead y las
 * lecturas a /api servidas desde caché (NetworkFirst). Las guardas fallan con
 * el toast de error habitual; aquí solo se informa del estado de red.
 */
export default function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (!offline) return null;
  return (
    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
      <WifiOff size={14} className="shrink-0" />
      <span>
        Sin conexión — mostrando datos en caché. Guardar cambios requiere conexión; reintentaremos al reconectar.
      </span>
    </div>
  );
}