import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CheckCircle2, Paperclip, Plus, Download, PenLine, Printer } from "lucide-react";
import type { Equipment, WorkOrder, Paged } from "@biomed/shared";
import { apiGet, apiPatch, apiPost } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, fmtMoney, humanize, inputCls, Modal, PageHeader, Pagination } from "../components/ui";
import { useToast } from "../components/Toast";
import { WORK_ORDER_STATUS } from "@biomed/shared";
import { downloadCsv } from "../utils/csv";
import Attachments from "../components/Attachments";
import CompleteWoModal from "../components/CompleteWoModal";
import BatchCompleteModal from "../components/BatchCompleteModal";

export default function WorkOrders() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [attachesFor, setAttachesFor] = useState<number | null>(null);
  const [completeFor, setCompleteFor] = useState<WorkOrder | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [batchOpen, setBatchOpen] = useState(false);
  const canEdit = hasRole("admin", "tecnico");

  const { data: woPage, isLoading } = useQuery({
    queryKey: ["work-orders", filter, q, page],
    queryFn: () =>
      apiGet<Paged<WorkOrder>>(
        `/api/work-orders?page=${page}&pageSize=25${filter ? `&status=${filter}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`
      ),
  });
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Partial<WorkOrder> }) => apiPatch(`/api/work-orders/${id}`, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["work-orders"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); },
  });

  const create = useMutation({
    mutationFn: (body: unknown) => apiPost("/api/work-orders", body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["work-orders"] }); toast.success("Orden de trabajo creada"); setCreateOpen(false); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo crear la orden"),
  });

  const items = woPage?.items ?? [];

  function exportCsv() {
    if (items.length === 0) return;
    downloadCsv(
      "ordenes-trabajo-biomed.csv",
      ["Equipo", "Tipo", "Estado", "Prioridad", "Apertura", "Cierre", "Abierta por", "Asignada a", "Descripción", "Resolución", "Coste", "Horas", "Origen"],
      items.map((w) => [w.equipmentName, w.type, w.status, w.priority, w.createdAt, w.closedAt, w.openedBy, w.assignedTo, w.description, w.resolution, w.cost, w.hours, w.source])
    );
  }

  const goto = (p: number) => {
    setPage(p);
    setSelected(new Set());
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const toggleSel = (id: number, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const selectedWos = items.filter((w) => selected.has(w.id));

  return (
    <div>
      <PageHeader
        title="Órdenes de trabajo"
        subtitle="Correctivas, preventivas e inspecciones sobre el parque biomédico."
        actions={
          <div className="flex gap-2">
            {items.length > 0 && (
              <Button variant="secondary" onClick={exportCsv}>
                <Download size={15} /> Exportar CSV
              </Button>
            )}
            {canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Nueva OT</Button>}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button onClick={() => { setFilter(""); setPage(1); setSelected(new Set()); }} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter === "" ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-300 hover:bg-slate-50"}`}>
          Todas
        </button>
        {WORK_ORDER_STATUS.map((s) => (
          <button key={s} onClick={() => { setFilter(filter === s ? "" : s); setPage(1); setSelected(new Set()); }} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter === s ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-300 hover:bg-slate-50"}`}>
            {humanize(s)}
          </button>
        ))}
        <input
          className="ml-auto w-56 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          placeholder="Buscar equipo, inventario, descripción…"
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); setSelected(new Set()); }}
        />
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando…</p>
      ) : items.length === 0 ? (
        <EmptyState
          message="No hay órdenes con ese filtro."
          action={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nueva OT</Button>}
        />
      ) : (
        <div className="space-y-3">
          {items.map((wo) => (
            <div key={wo.id} className={`rounded-xl border p-4 shadow-sm transition ${selected.has(wo.id) ? "border-blue-400 bg-blue-50/40 ring-1 ring-blue-200" : "border-slate-200 bg-white"}`}>
              <div className="flex items-start gap-3">
                {canEdit && !["completada", "cancelada"].includes(wo.status) && (
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
                    checked={selected.has(wo.id)}
                    onChange={(e) => toggleSel(wo.id, e.target.checked)}
                    title="Seleccionar para cierre en lote"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/equipos/${wo.equipmentId}`} className="font-medium text-blue-700 hover:underline">{wo.equipmentName}</Link>
                    <Badge status={wo.status} />
                    <Badge status={wo.type}>{wo.type}</Badge>
                    <span className="text-xs text-slate-400">{fmtDate(wo.createdAt)}</span>
                    {wo.plannedDate && <Badge status="proximo">Plan: {wo.plannedDate.slice(0, 10)}</Badge>}
                  </div>
                  <p className="mt-2 text-sm text-slate-600">{wo.description}</p>
                  {(wo.resolution || wo.cost != null) && (
                    <p className="mt-1 text-xs text-slate-400">
                      {wo.resolution && `Resolución: ${wo.resolution}`}
                      {wo.cost != null && ` · Coste: ${fmtMoney(wo.cost)}`}
                      {wo.hours != null && ` · ${wo.hours} h`}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-slate-400">
                    {wo.openedBy} {wo.assignedTo && `→ ${wo.assignedTo}`} {wo.closedAt && `· Cierre ${fmtDate(wo.closedAt)}`}
                  </p>
                  {wo.signedBy && (
                    <p className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <PenLine size={12} /> Firmada por {wo.signedBy} · {fmtDate(wo.signedAt)}
                    </p>
                  )}
                </div>
                {canEdit && !["completada", "cancelada"].includes(wo.status) && (
                  <div className="flex shrink-0 flex-col gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setAttachesFor(wo.id)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-50 hover:text-blue-600"
                        title="Adjuntos de la OT"
                      >
                        <Paperclip size={13} />
                      </button>
                      <select
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        value={wo.status}
                        onChange={(e) => patch.mutate({ id: wo.id, body: { status: e.target.value as WorkOrder["status"] } })}
                      >
                        {WORK_ORDER_STATUS.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                      </select>
                    </div>
                    <input
                      type="date"
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600"
                      value={wo.plannedDate ?? ""}
                      onChange={(e) => patch.mutate({ id: wo.id, body: { plannedDate: e.target.value || null } })}
                      title="Planificar esta OT (aparecerá en la agenda del técnico)"
                    />
                    <button className="flex items-center gap-1 text-left text-xs font-medium text-emerald-700 hover:underline" onClick={() => setCompleteFor(wo)}>
                      <CheckCircle2 size={13} /> Checklist + firma y cerrar…
                    </button>
                  </div>
                )}
                <div className="flex shrink-0 flex-col gap-1.5">
                  <Link
                    to={`/ordenes/${wo.id}/imprimir`}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-500 transition hover:bg-slate-50 hover:text-blue-600"
                    title="Documento imprimible de la OT"
                  >
                    <Printer size={13} /> Imprimir OT
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {woPage && <Pagination page={woPage.page} total={woPage.total} pageSize={woPage.pageSize} onChange={goto} />}

      {selected.size > 0 && (
        <div className="sticky bottom-4 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <p className="text-sm font-medium text-slate-700">
            {selected.size} OT(s) seleccionadas
            {selected.size > 1 && <span className="ml-2 text-xs text-slate-400">Se aplicará la misma firma y resolución</span>}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setSelected(new Set())}>Cancelar selección</Button>
            <Button onClick={() => setBatchOpen(true)} className="!bg-emerald-600 hover:!bg-emerald-700" disabled={selectedWos.length !== selected.size}>
              <CheckCircle2 size={15} /> Cerrar en lote
            </Button>
          </div>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nueva orden de trabajo">
        <CreateForm equipment={equipment ?? []} onDone={(body) => create.mutate(body)} />
      </Modal>

      <Modal open={attachesFor != null} onClose={() => setAttachesFor(null)} title={`Adjuntos de la OT #${attachesFor ?? ""}`}>
        {attachesFor != null && <Attachments entityType="work_order" entityId={attachesFor} />}
      </Modal>

      {completeFor && <CompleteWoModal wo={completeFor} onClose={() => setCompleteFor(null)} />}
      {batchOpen && (
        <BatchCompleteModal
          wos={selectedWos}
          onClose={() => {
            setBatchOpen(false);
            setSelected(new Set());
          }}
        />
      )}
    </div>
  );
}

function CreateForm({ equipment, onDone }: { equipment: Equipment[]; onDone: (body: unknown) => void }) {
  const [equipmentId, setEquipmentId] = useState(equipment[0]?.id ?? 0);
  const [type, setType] = useState("correctiva");
  const [priority, setPriority] = useState("media");
  const [description, setDescription] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onDone({ equipmentId, type, priority, description }); }} className="space-y-4">
      <Field label="Equipo" required>
        <select className={inputCls} value={equipmentId} onChange={(e) => setEquipmentId(Number(e.target.value))}>
          {equipment.map((e) => <option key={e.id} value={e.id}>{e.name} — {e.serial}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Tipo">
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value)}>
            {["correctiva", "preventiva", "inspeccion", "instalacion", "retirada"].map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Prioridad">
          <select className={inputCls} value={priority} onChange={(e) => setPriority(e.target.value)}>
            {["alta", "media", "baja"].map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Descripción" required>
        <textarea className={inputCls} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="flex justify-end"><Button type="submit" disabled={!equipmentId || description.length < 5}>Crear</Button></div>
    </form>
  );
}