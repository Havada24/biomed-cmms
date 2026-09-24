import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { apiGet, apiPost } from "../api";

interface Mine {
  items: Array<{ id: number; type: string; title: string; message: string | null; createdAt: string; read: boolean }>;
  unread: number;
}

/** Campana de notificaciones in-app (PM, contratos, repuestos, calibraciones). */
export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["notifications-mine"],
    queryFn: () => apiGet<Mine>("/api/notifications/mine?limit=20"),
    refetchInterval: 60_000,
  });

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const readAll = useMutation({
    mutationFn: () => apiPost("/api/notifications/read-all"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications-mine"] }),
  });

  const readOne = useMutation({
    mutationFn: (id: number) => apiPost(`/api/notifications/read/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications-mine"] }),
  });

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-full border border-slate-200 bg-white p-2 text-slate-500 shadow-md transition hover:bg-slate-50 hover:text-slate-700"
        title="Notificaciones"
      >
        <Bell size={18} />
        {(data?.unread ?? 0) > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
            {data!.unread > 99 ? "99+" : data!.unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <p className="text-sm font-semibold text-slate-700">Notificaciones</p>
            {(data?.unread ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => readAll.mutate()}
                className="flex items-center gap-1 text-xs text-blue-600 hover:underline"
              >
                <CheckCheck size={12} /> Marcar todas
              </button>
            )}
          </div>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {!data || data.items.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-slate-400">Sin notificaciones.</li>
            ) : (
              data.items.map((n) => (
                <li key={n.id} className={`px-3 py-2.5 ${n.read ? "opacity-60" : ""}`}>
                  <button type="button" className="w-full text-left" onClick={() => !n.read && readOne.mutate(n.id)}>
                    <p className="text-sm font-medium text-slate-700">
                      {!n.read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-blue-500" />}
                      {n.title}
                    </p>
                    {n.message && <p className="mt-0.5 text-xs text-slate-500">{n.message}</p>}
                    <p className="mt-1 text-[10px] text-slate-400">{new Date(n.createdAt).toLocaleString("es-ES")}</p>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}