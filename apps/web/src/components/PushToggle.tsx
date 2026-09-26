import { useEffect, useState } from "react";
import { BellOff, BellRing } from "lucide-react";
import { api, apiGet, apiPost } from "../api";
import { useToast } from "./Toast";

/** Convierte la clave VAPID (base64url) al ArrayBuffer que exige pushManager.subscribe. */
function urlBase64ToUint8Array(base64: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const u8 = Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  return u8.buffer as ArrayBuffer;
}

const pushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

/** Interruptor de notificaciones push (Web Push) del usuario en la PWA instalada. */
export default function PushToggle() {
  const toast = useToast();
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await apiGet<{ key: string | null }>("/api/push/public-key");
        if (!alive) return;
        setVapidKey(res.key);
        if (res.key && pushSupported()) {
          const reg = await navigator.serviceWorker.getRegistration();
          setEnabled(Boolean(reg && (await reg.pushManager.getSubscription())));
        }
      } catch {
        /* sin push configurado en el servidor */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!vapidKey || !pushSupported()) return null;

  const disable = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      try {
        await api("/api/push/subscribe", { method: "DELETE", body: JSON.stringify({ endpoint }) });
      } catch {
        /* suscripción ya eliminada en el servidor */
      }
    }
    setEnabled(false);
    toast.success("Notificaciones push desactivadas");
  };

  const enable = async () => {
    if (Notification.permission === "denied") {
      toast.error("Permiso de notificaciones denegado en el navegador");
      return;
    }
    if (Notification.permission === "default") {
      const granted = (await Notification.requestPermission()) === "granted";
      if (!granted) {
        toast.error("Permiso de notificaciones no concedido");
        return;
      }
    }
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) await existing.unsubscribe();
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
    const j = sub.toJSON();
    await apiPost("/api/push/subscribe", {
      endpoint: j.endpoint,
      keys: { p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" },
    });
    setEnabled(true);
    toast.success("Notificaciones push activadas");
  };

  const toggle = async () => {
    setBusy(true);
    try {
      if (enabled) await disable();
      else await enable();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo cambiar el estado de las notificaciones");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      onClick={() => void toggle()}
      disabled={busy}
      title={enabled ? "Desactivar notificaciones push" : "Activar notificaciones push en este dispositivo"}
      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-60"
    >
      {enabled ? <BellRing size={16} className="text-emerald-400" /> : <BellOff size={16} />}
      {busy ? "Ajustando…" : enabled ? "Notificaciones activadas" : "Activar notificaciones"}
    </button>
  );
}