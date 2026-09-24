import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CalendarClock, CalendarDays, Play, Plus } from "lucide-react";
import type { Equipment, PmSchedule } from "@biomed/shared";
import { apiGet, apiPost, apiPut } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, humanize, inputCls, Modal, PageHeader } from "../components/ui";

export default function PM() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"" | "vencido" | "proximo" | "al_dia">("");
  const [createOpen, setCreateOpen] = useState(false);
  const canEdit = hasRole("admin", "tecnico");

  const { data: pms, isLoading } = useQuery({ queryKey: ["pm"], queryFn: () => apiGet<PmSchedule[]>("/api/pm") });
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });

  const run = useMutation({
    mutationFn: (id: number) => apiPost(`/api/pm/${id}/run`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pm"] });
      qc.invalidateQueries({ queryKey: ["work-orders"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const create = useMutation({
    mutationFn: (body: unknown) => apiPost("/api/pm", body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pm"] }); setCreateOpen(false); },
  });

  const filtered = pms?.filter((p) => !filter || (p as PmSchedule & { state: string }).state === filter) ?? [];

  const iconByState = { al_dia: "🟢", proximo: "🟡", vencido: "🔴" };

  return (
    <div>
      <PageHeader
        title="Mantenimiento preventivo"
        subtitle="Planes periódicos según riesgo del equipo (RD 1616/2009)."
        actions={
          <div className="flex gap-2">
            <Link to="/calendario" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">
              <CalendarDays size={15} /> Calendario
            </Link>
            {canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Nuevo plan</Button>}
          </div>
        }
      />

      <div className="mb-4 flex gap-2">
        {([["", "Todos"], ["vencido", "🔴 Vencidos"], ["proximo", "🟡 Próximos"], ["al_dia", "🟢 Al día"]] as const).map(([v, label]) => (
          <button key={v} onClick={() => setFilter(v)} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter === v ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-300 hover:bg-slate-50"}`}>
            {label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-400">Cargando…</p>
      ) : filtered.length === 0 ? (
        <EmptyState message="No hay planes PM con ese filtro." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((p) => {
            const st = (p as PmSchedule & { state: string }).state;
            return (
              <Card key={p.id} className="flex flex-col" title={
                <span className="flex items-center gap-2">
                  <span>{iconByState[st as keyof typeof iconByState]}</span>
                  {p.title}
                </span>
              } actions={<Badge status={st}>{humanize(st)}</Badge>}>
                <div className="space-y-3 text-sm">
                  <p className="text-slate-600">
                    <Link to={`/equipos/${p.equipmentId}`} className="font-medium text-blue-700 hover:underline">{p.equipmentName}</Link>
                    <span className="ml-2 text-xs text-slate-400">cada {p.intervalDays} días</span>
                  </p>
                  <div className="flex items-center gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><CalendarClock size={13} /> Próxima: <b className="text-slate-700">{fmtDate(p.nextDue)}</b></span>
                    <span>Última: {fmtDate(p.lastRun)}</span>
                  </div>
                  <ul className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                    {p.templateChecks.map((c, i) => <li key={i} className="flex items-center gap-1.5 py-0.5"><span className="text-emerald-500">✓</span> {c}</li>)}
                  </ul>
                  {canEdit && (
                    <Button variant="secondary" className="w-full justify-center" onClick={() => confirm(`¿Ejecutar PM "${p.title}" ahora? Generará una OT preventiva.`) && run.mutate(p.id)}>
                      <Play size={14} /> Ejecutar y generar OT
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo plan de PM">
        <CreatePlan equipment={equipment ?? []} onDone={(body) => create.mutate(body)} />
      </Modal>
    </div>
  );
}

function CreatePlan({ equipment, onDone }: { equipment: Equipment[]; onDone: (body: unknown) => void }) {
  const [equipmentId, setEquipmentId] = useState(equipment[0]?.id ?? 0);
  const [title, setTitle] = useState("");
  const [intervalDays, setIntervalDays] = useState(180);
  const [checks, setChecks] = useState("Seguridad eléctrica (IEC 62353)\nVerificación funcional");

  return (
    <form onSubmit={(e) => { e.preventDefault(); onDone({ equipmentId, title, intervalDays, templateChecks: checks.split("\n").map((s) => s.trim()).filter(Boolean) }); }} className="space-y-4">
      <Field label="Equipo" required>
        <select className={inputCls} value={equipmentId} onChange={(e) => setEquipmentId(Number(e.target.value))}>
          {equipment.map((e) => <option key={e.id} value={e.id}>{e.name} — {e.serial}</option>)}
        </select>
      </Field>
      <Field label="Título del plan" required>
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="PM monitor multiparamétrico" />
      </Field>
      <Field label="Periodicidad (días)" required>
        <input type="number" min={1} className={inputCls} value={intervalDays} onChange={(e) => setIntervalDays(Number(e.target.value))} />
      </Field>
      <Field label="Lista de comprobaciones (una por línea)" required>
        <textarea className={inputCls} rows={4} value={checks} onChange={(e) => setChecks(e.target.value)} />
      </Field>
      <div className="flex justify-end"><Button type="submit" disabled={!title || !equipmentId}>Crear plan</Button></div>
    </form>
  );
}