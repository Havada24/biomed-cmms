import { useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, HeartPulse } from "lucide-react";
import type { Equipment } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { Button, Field, inputCls } from "../components/ui";

export default function AvisoPublico() {
  const [params] = useSearchParams();
  const eqId = Number(params.get("id"));
  const { data: equipment } = useQuery({
    queryKey: ["equipment", eqId],
    queryFn: () => apiGet<Equipment[]>(`/api/equipment`),
  });
  const equipo = useMemo(() => equipment?.find((e) => e.id === eqId), [equipment, eqId]);

  const [reportedBy, setReportedBy] = useState("");
  const [description, setDescription] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiPost("/api/public/aviso", { equipmentId: eqId, reportedBy, description });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al enviar el aviso");
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-slate-900 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-500/15">
            <HeartPulse className="text-emerald-600" size={24} />
          </div>
          <div>
            <h1 className="font-bold text-slate-800">Comunicar avería</h1>
            <p className="text-xs text-slate-500">Servicio de electromedicina — {equipo?.department ?? ""}</p>
          </div>
        </div>

        {!equipo ? (
          <p className="text-sm text-slate-400">Equipo no encontrado. Verifica el código QR.</p>
        ) : done ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="text-emerald-500" size={48} />
            <p className="font-semibold text-slate-800">Aviso registrado</p>
            <p className="text-sm text-slate-500">El técnico de electromedicina atenderá <b>{equipo.name}</b> ({equipo.location}) lo antes posible.</p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <p className="font-medium text-slate-700">{equipo.name}</p>
              <p className="text-xs text-slate-500">{equipo.brand} {equipo.model} · {equipo.location}</p>
            </div>
            <Field label="Tu nombre" required>
              <input className={inputCls} value={reportedBy} onChange={(e) => setReportedBy(e.target.value)} placeholder="Nombre y servicio" />
            </Field>
            <Field label="¿Qué ocurre?" required>
              <textarea className={inputCls} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe la incidencia…" />
            </Field>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <Button type="submit" className="w-full justify-center" disabled={description.length < 5}>
              Enviar aviso a electromedicina
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}