import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Pencil, Plus, Search } from "lucide-react";
import type { Equipment, Nc, Paged } from "@biomed/shared";
import { NC_SOURCES, NC_STATES } from "@biomed/shared";
import { apiGet, apiPatch, apiPost } from "../api";
import { Badge, Button, EmptyState, ErrorBlock, Field, fmtDate, humanize, inputCls, LoadingBlock, Modal, PageHeader } from "../components/ui";
import { useToast } from "../components/Toast";

type NcSummary = { abiertas: number; enCurso: number; cerradas: number; altaPrioridad: number };

const stateBadge: Record<string, string> = { abierta: "averiado", en_curso: "proximo", cerrada: "operativo" };
const sevLabel: Record<string, string> = { alta: "🔴 Alta", media: "🟡 Media", baja: "🟢 Baja" };

export default function Calidad() {
  const qc = useQueryClient();
  const toast = useToast();
  const [state, setState] = useState<"" | (typeof NC_STATES)[number]>("");
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editFor, setEditFor] = useState<Nc | null>(null);
  const [closing, setClosing] = useState<Nc | null>(null);

  const { data: page, isLoading, isError, refetch } = useQuery({
    queryKey: ["nc", state, q],
    queryFn: () =>
      apiGet<Paged<Nc>>(
        `/api/non-conformities?page=1&pageSize=100${state ? `&state=${state}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`
      ),
  });
  const { data: summary } = useQuery({ queryKey: ["nc-summary"], queryFn: () => apiGet<NcSummary>("/api/non-conformities/summary") });

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["nc"] });
    qc.invalidateQueries({ queryKey: ["nc-summary"] });
  };

  const items = page?.items ?? [];

  return (
    <div>
      <PageHeader
        title="No conformidades y acciones correctivas"
        subtitle="Registro ISO 9001 §10.2: incidencias de mantenimiento, causa raíz y acción correctiva con seguimiento."
        actions={
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className={`${inputCls} w-52 pl-8`} placeholder="Buscar NC…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nueva NC</Button>
          </div>
        }
      />

      {/* Resumen */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Sum k="Abiertas" v={summary?.abiertas ?? 0} tone="text-rose-600" />
        <Sum k="En curso" v={summary?.enCurso ?? 0} tone="text-amber-600" />
        <Sum k="Cerradas" v={summary?.cerradas ?? 0} tone="text-emerald-600" />
        <Sum k="Alta prioridad pendientes" v={summary?.altaPrioridad ?? 0} tone="text-rose-700" />
      </div>

      <div className="mb-4 flex gap-2">
        {([["", "Todas"], ["abierta", "Abiertas"], ["en_curso", "En curso"], ["cerrada", "Cerradas"]] as const).map(([v, label]) => (
          <button
            key={v}
            onClick={() => setState(v)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${state === v ? "bg-slate-800 text-white" : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {isError ? (
        <ErrorBlock message="No se pudieron cargar las no conformidades" onRetry={() => refetch()} />
      ) : isLoading ? (
        <LoadingBlock rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          message="Sin no conformidades con ese filtro. Regístralas para hacer seguimiento de la calidad del servicio."
          action={<Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nueva NC</Button>}
        />
      ) : (
        <div className="space-y-3">
          {items.map((n) => (
            <div key={n.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-slate-500">{n.code}</span>
                <Badge status={stateBadge[n.state]}>{humanize(n.state)}</Badge>
                <span className="text-sm">{sevLabel[n.severity]}</span>
                <Badge status={n.source}>{n.source}</Badge>
              </div>
              <p className="mt-2 text-sm font-medium text-slate-800">{n.title}</p>
              <p className="text-sm text-slate-600">{n.description}</p>
              <p className="mt-1 text-xs text-slate-400">
                Detectada {fmtDate(n.foundAt)} por {n.reportedBy}
                {n.equipmentId && (
                  <Link to={`/equipos/${n.equipmentId}`} className="ml-2 font-medium text-blue-700 hover:underline">Equipo #{n.equipmentId}</Link>
                )}
                {n.workOrderId && <span className="ml-1 font-mono text-slate-500">· OT #{n.workOrderId}</span>}
              </p>
              {(n.cause || n.action || n.correctiveOwner) && (
                <div className="mt-2 grid gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 sm:grid-cols-2">
                  {n.cause && <p><b>Causa:</b> {n.cause}</p>}
                  {n.action && <p><b>Acción correctiva:</b> {n.action}</p>}
                  {n.correctiveOwner && <p><b>Responsable:</b> {n.correctiveOwner}</p>}
                  {n.correctiveDue && <p><b>Fecha límite:</b> {fmtDate(n.correctiveDue)}</p>}
                </div>
              )}
              {n.closedBy && n.closedAt && (
                <div className="mt-2 space-y-1">
                  <p className="flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 size={12} /> Cerrada por {n.closedBy} · {fmtDate(n.closedAt)}
                  </p>
                  {n.eficacia === "eficaz" && (
                    <p className="text-xs text-slate-600">
                      ✓ Acción correctiva verificada como eficaz
                      {n.eficaciaBy ? ` por ${n.eficaciaBy}` : ""}
                      {n.eficaciaNota ? ` — ${n.eficaciaNota}` : ""}
                    </p>
                  )}
                </div>
              )}
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" onClick={() => setEditFor(n)}><Pencil size={13} /> Editar</Button>
                {n.state !== "cerrada" && (
                  <Button variant="secondary" className="!text-emerald-700" onClick={() => setClosing(n)}>
                    <CheckCircle2 size={13} /> Cerrar NC
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Registrar no conformidad (ISO 9001)">
        <NcForm onDone={() => { setCreateOpen(false); inval(); }} />
      </Modal>
      <Modal open={Boolean(editFor)} onClose={() => setEditFor(null)} title={`Editar ${editFor?.code ?? "NC"}`}>
        {editFor && <NcForm defaultValues={editFor} onDone={() => { setEditFor(null); inval(); }} />}
      </Modal>
      <Modal open={Boolean(closing)} onClose={() => setClosing(null)} title="Cerrar NC — verificación de eficacia">
        {closing && <CloseNcForm nc={closing} onDone={() => setClosing(null)} />}
      </Modal>
    </div>
  );
}

function Sum({ k, v, tone }: { k: string; v: number; tone: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{k}</p>
      <p className={`text-2xl font-bold ${tone}`}>{v}</p>
    </div>
  );
}

function CloseNcForm({ nc, onDone }: { nc: Nc; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [eficacia, setEficacia] = useState<"eficaz" | "no_eficaz">("eficaz");
  const [nota, setNota] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      apiPost(`/api/non-conformities/${nc.id}/close`, {
        eficacia,
        nota: nota.trim() === "" ? undefined : nota.trim(),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["nc"] });
      qc.invalidateQueries({ queryKey: ["nc-summary"] });
      toast.success(eficacia === "eficaz" ? "NC cerrada con eficacia verificada" : "NC registrada como no eficaz (sigue abierta)");
      onDone();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo cerrar la NC"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} className="space-y-4">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        {nc.code} · {nc.title}
      </p>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">
          ¿La acción correctiva ha sido eficaz? (ISO 9001 §10.2 c)
        </p>
        <div className="space-y-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50">
            <input type="radio" name="eficacia" checked={eficacia === "eficaz"} onChange={() => setEficacia("eficaz")} className="accent-emerald-600" />
            Eficaz — la NC puede cerrarse
          </label>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 has-[:checked]:border-rose-400 has-[:checked]:bg-rose-50">
            <input type="radio" name="eficacia" checked={eficacia === "no_eficaz"} onChange={() => setEficacia("no_eficaz")} className="accent-rose-600" />
            No eficaz — la NC permanece abierta hasta revisar la causa raíz
          </label>
        </div>
      </div>
      <Field label="Nota de verificación (opcional)">
        <textarea
          className={inputCls}
          rows={3}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Evidencia: reensayo del equipo, inspección posterior, resultado de la acción…"
        />
      </Field>
      {mut.isError && <p className="text-xs font-medium text-rose-600">{mut.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" type="button" onClick={onDone}>Cancelar</Button>
        <Button type="submit" disabled={mut.isPending}>
          <CheckCircle2 size={14} /> {mut.isPending ? "Cerrando…" : "Confirmar cierre"}
        </Button>
      </div>
    </form>
  );
}

function NcForm({ defaultValues, onDone }: { defaultValues?: Nc | null; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const [f, setF] = useState({
    title: defaultValues?.title ?? "",
    description: defaultValues?.description ?? "",
    severity: defaultValues?.severity ?? "media",
    source: defaultValues?.source ?? "manual",
    equipmentId: defaultValues?.equipmentId ? String(defaultValues.equipmentId) : "",
    cause: defaultValues?.cause ?? "",
    action: defaultValues?.action ?? "",
    correctiveOwner: defaultValues?.correctiveOwner ?? "",
    correctiveDue: defaultValues?.correctiveDue ?? "",
    state: defaultValues?.state ?? "abierta",
    notes: defaultValues?.notes ?? "",
  });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title.trim(),
        description: f.description.trim(),
        severity: f.severity as Nc["severity"],
        source: f.source as Nc["source"],
        equipmentId: f.equipmentId ? Number(f.equipmentId) : null,
        cause: f.cause.trim() || null,
        action: f.action.trim() || null,
        correctiveOwner: f.correctiveOwner.trim() || null,
        correctiveDue: f.correctiveDue || null,
        state: f.state as Nc["state"],
        notes: f.notes.trim() || null,
      };
      return defaultValues
        ? apiPatch(`/api/non-conformities/${defaultValues.id}`, body)
        : apiPost("/api/non-conformities", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["nc"] });
      qc.invalidateQueries({ queryKey: ["nc-summary"] });
      toast.success(defaultValues ? `NC ${defaultValues.code} actualizada` : "NC registrada");
      onDone();
    },
    onError: (e) => { setError((e as Error).message); toast.error((e as Error).message); },
  });

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
      className="space-y-4"
    >
      <Field label="Título" required>
        <input className={inputCls} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="P. ej. Reincidencia en fuga de corriente" />
      </Field>
      <Field label="Descripción" required>
        <textarea className={inputCls} rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="Qué ha ocurrido y dónde…" />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Severidad">
          <select className={inputCls} value={f.severity} onChange={(e) => set("severity", e.target.value)}>
            <option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option>
          </select>
        </Field>
        <Field label="Origen">
          <select className={inputCls} value={f.source} onChange={(e) => set("source", e.target.value)}>
            {NC_SOURCES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
        </Field>
        <Field label="Estado">
          <select className={inputCls} value={f.state} onChange={(e) => set("state", e.target.value)}>
            {NC_STATES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Equipo implicado (opcional)">
        <select className={inputCls} value={f.equipmentId} onChange={(e) => set("equipmentId", e.target.value)}>
          <option value="">— Sin equipo —</option>
          {equipment?.map((eq) => <option key={eq.id} value={eq.id}>{eq.name} ({eq.inventoryNo ?? eq.serial})</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Causa raíz (5 porqués)">
          <input className={inputCls} value={f.cause} onChange={(e) => set("cause", e.target.value)} placeholder="P. ej. falta de formación en el uso" />
        </Field>
        <Field label="Acción correctiva">
          <input className={inputCls} value={f.action} onChange={(e) => set("action", e.target.value)} placeholder="P. ej. reciclar al personal / sustituir pieza" />
        </Field>
        <Field label="Responsable">
          <input className={inputCls} value={f.correctiveOwner} onChange={(e) => set("correctiveOwner", e.target.value)} />
        </Field>
        <Field label="Fecha límite">
          <input type="date" className={inputCls} value={f.correctiveDue} onChange={(e) => set("correctiveDue", e.target.value)} />
        </Field>
      </div>
      <Field label="Observaciones">
        <textarea className={inputCls} rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2">
        {defaultValues && <Button variant="ghost" onClick={onDone}>Cancelar</Button>}
        <Button type="submit" disabled={save.isPending || !f.title.trim() || !f.description.trim()}>
          {save.isPending ? "Guardando…" : defaultValues ? "Guardar cambios" : "Registrar NC"}
        </Button>
      </div>
    </form>
  );
}