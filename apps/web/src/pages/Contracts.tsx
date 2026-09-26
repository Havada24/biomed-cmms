import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, FileSignature, Pencil, Plus, Trash2 } from "lucide-react";
import type { Contract, Equipment, Paged, Supplier } from "@biomed/shared";
import { CONTRACT_TYPES } from "@biomed/shared";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, fmtMoney, inputCls, Modal, PageHeader, Pagination } from "../components/ui";
import { useToast } from "../components/Toast";

type ContractList = Contract & { state: "vigente" | "proximo" | "vencido" | "indefinido" };

function daysUntil(end: string | null): number | null {
  if (!end) return null;
  return Math.ceil((new Date(end).getTime() - Date.now()) / (24 * 3600 * 1000));
}

const statusColor: Record<string, string> = { vigente: "operativo", proximo: "proximo", vencido: "averiado", indefinido: "en_espera_pieza" };

const CONTRACTS_PAGE = 8;

export default function Contracts() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canEdit = hasRole("admin", "tecnico");
  const canDelete = hasRole("admin");
  const [createOpen, setCreateOpen] = useState(false);
  const [editFor, setEditFor] = useState<Contract | null>(null);
  const [page, setPage] = useState(1);

  const { data: contracts, isLoading } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet<ContractList[]>("/api/contracts"),
  });

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["contracts"] });
    qc.invalidateQueries({ queryKey: ["alerts"] });
  };

  const groups = useMemo(() => {
    const byEnd = (arr: ContractList[]) =>
      arr.slice().sort((a, b) => (a.endDate ?? "9999-99-99").localeCompare(b.endDate ?? "9999-99-99"));
    const all = contracts ?? [];
    const c30 = byEnd(all.filter((c) => { const d = daysUntil(c.endDate); return d != null && d >= 0 && d <= 30; }));
    const c60 = byEnd(all.filter((c) => { const d = daysUntil(c.endDate); return d != null && d > 30 && d <= 60; }));
    const c90 = byEnd(all.filter((c) => { const d = daysUntil(c.endDate); return d != null && d > 60 && d <= 90; }));
    return { vencidos: byEnd(all.filter((c) => { const d = daysUntil(c.endDate); return d != null && d < 0; })), c30, c60, c90 };
  }, [contracts]);

  const remove = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/contracts/${id}`),
    onSuccess: () => { inval(); toast.success("Contrato eliminado"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo eliminar el contrato"),
  });

  return (
    <div>
      <PageHeader
        title="Contratos y garantías"
        subtitle="Mantenimiento externo, garantías ampliadas y servicios técnicos con aviso de vencimiento."
        actions={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo contrato</Button>}
      />

      {isLoading ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando…</p>
      ) : !contracts || contracts.length === 0 ? (
        <EmptyState
          message="Sin contratos registrados."
          action={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo contrato</Button>}
        />
      ) : (
        <div>
          {/* Agenda de vencimientos */}
          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <CalendarClock size={15} /> Agenda de vencimientos
            </p>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <AgendaCol title="Vencidos" tone="averiado" items={groups.vencidos} />
              <AgendaCol title="Próximos 30 días" tone="proximo" items={groups.c30} />
              <AgendaCol title="31–60 días" tone="proximo" items={groups.c60} />
              <AgendaCol title="61–90 días" tone="operativo" items={groups.c90} />
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
          {(contracts ?? []).slice((Math.min(page, Math.max(1, Math.ceil((contracts?.length ?? 0) / CONTRACTS_PAGE))) - 1) * CONTRACTS_PAGE, Math.min(page, Math.max(1, Math.ceil((contracts?.length ?? 0) / CONTRACTS_PAGE))) * CONTRACTS_PAGE).map((c) => {
            const d = daysUntil(c.endDate);
            const daysTxt = d == null ? "indefinido" : d < 0 ? `vencido hace ${-d} d` : `vence en ${d} d`;
            return (
              <Card
                key={c.id}
                title={
                  <span className="flex items-center gap-2">
                    <FileSignature size={16} className="text-slate-400" />
                    {c.supplier}
                  </span>
                }
                actions={<Badge status={statusColor[c.state]}>{c.state === "proximo" && d != null && d >= 0 ? `vence en ${d} d` : c.state}</Badge>}
              >
                <div className="space-y-2 text-sm">
                  <div className="flex flex-wrap gap-2">
                    <Badge status={c.type}>{c.type}</Badge>
                    {c.equipmentName && <span className="text-xs text-slate-500">Equipo: {c.equipmentName}</span>}
                  </div>
                  {c.description && <p className="text-slate-600">{c.description}</p>}
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
                    <span>Inicio: <b className="text-slate-700">{c.startDate ? fmtDate(c.startDate) : "—"}</b></span>
                    <span>Fin: <b className={d != null && d < 30 ? "text-rose-600" : "text-slate-700"}>{c.endDate ? fmtDate(c.endDate) : "—"}</b></span>
                    <span>{daysTxt}</span>
                    <span>Coste anual: <b className="text-slate-700">{c.annualCost != null ? fmtMoney(c.annualCost) : "—"}</b></span>
                  </div>
                  {c.notes && <p className="rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-500">{c.notes}</p>}
                  {canEdit && (
                    <div className="flex gap-2 pt-1">
                      <Button variant="secondary" className="flex-1 justify-center" onClick={() => setEditFor(c)}>
                        <Pencil size={13} /> Editar
                      </Button>
                      {canDelete && (
                        <Button variant="ghost" className="flex-1 justify-center text-rose-600" onClick={() => confirm(`¿Eliminar contrato de ${c.supplier}?`) && remove.mutate(c.id)}>
                          <Trash2 size={13} /> Eliminar
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
          </div>
          <Pagination page={Math.min(page, Math.max(1, Math.ceil((contracts?.length ?? 0) / CONTRACTS_PAGE)))} total={contracts?.length ?? 0} pageSize={CONTRACTS_PAGE} onChange={setPage} />
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo contrato">
        <ContractForm defaultValues={null} onDone={() => { setCreateOpen(false); inval(); }} />
      </Modal>
      <Modal open={Boolean(editFor)} onClose={() => setEditFor(null)} title={`Editar contrato — ${editFor?.supplier ?? ""}`}>
        {editFor && <ContractForm defaultValues={editFor} onDone={() => { setEditFor(null); inval(); }} />}
      </Modal>
    </div>
  );
}

function AgendaCol({ title, tone, items }: { title: string; tone: string; items: ContractList[] }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
      <p className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title} <Badge status={tone}>{items.length}</Badge>
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">—</p>
      ) : (
        <ul className="space-y-2">
          {items.map((c) => {
            const d = daysUntil(c.endDate);
            return (
              <li key={c.id} className="text-xs">
                <p className="font-medium text-slate-700">{c.supplier}</p>
                <p className="text-slate-400">
                  {c.equipmentName ?? c.type}
                  {c.endDate && (
                    <span className={d != null && d < 0 ? "font-semibold text-rose-600" : ""}>
                      {" "}· {fmtDate(c.endDate)}
                      {d != null && (d < 0 ? ` (vencido hace ${-d} d)` : ` (en ${d} d)`)}
                    </span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ContractForm({ defaultValues, onDone }: { defaultValues: Contract | null; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const { data: suppliers } = useQuery({
    queryKey: ["suppliers", "contracts"],
    queryFn: () => apiGet<Paged<Supplier>>("/api/suppliers?page=1&pageSize=200"),
  });
  const [f, setF] = useState({
    supplier: defaultValues?.supplier ?? "",
    supplierId: defaultValues?.supplierId ?? 0,
    type: defaultValues?.type ?? "mantenimiento",
    equipmentId: defaultValues?.equipmentId ?? 0,
    description: defaultValues?.description ?? "",
    startDate: defaultValues?.startDate ?? "",
    endDate: defaultValues?.endDate ?? "",
    annualCost: defaultValues?.annualCost != null ? String(defaultValues.annualCost) : "",
    notes: defaultValues?.notes ?? "",
  });
  const isEdit = Boolean(defaultValues);
  const mut = useMutation({
    mutationFn: () => {
      const body = {
        supplier: f.supplier,
        supplierId: f.supplierId || null,
        type: f.type as Contract["type"],
        equipmentId: f.equipmentId || null,
        description: f.description || null,
        startDate: f.startDate || null,
        endDate: f.endDate || null,
        annualCost: f.annualCost === "" ? null : Number(f.annualCost),
        notes: f.notes || null,
      };
      return isEdit ? apiPut(`/api/contracts/${defaultValues!.id}`, body) : apiPost("/api/contracts", body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["contracts"] }); toast.success(isEdit ? "Contrato actualizado" : "Contrato creado"); onDone(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo guardar el contrato"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} className="grid grid-cols-2 gap-4">
      <Field label="Proveedor / empresa" required><input className={inputCls} value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
      <Field label="Proveedor del maestro (ERP)">
        <select
          className={inputCls}
          value={f.supplierId}
          onChange={(e) => {
            const id = Number(e.target.value);
            const s = suppliers?.items.find((x) => x.id === id);
            setF({ ...f, supplierId: id, supplier: s ? s.name : f.supplier });
          }}
        >
          <option value={0}>— Sin enlazar —</option>
          {suppliers?.items.filter((s) => s.active).map((s) => (
            <option key={s.id} value={s.id}>{s.name} · {s.cif}</option>
          ))}
        </select>
        <p className="mt-1 text-[11px] text-slate-400">Al elegirlo se rellena el nombre de arriba y se guarda la referencia del proveedor.</p>
      </Field>
      <Field label="Tipo">
        <select className={inputCls} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Contract["type"] })}>
          {CONTRACT_TYPES.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
        </select>
      </Field>
      <div className="col-span-2"><Field label="Equipo asociado (opcional)">
        <select className={inputCls} value={f.equipmentId} onChange={(e) => setF({ ...f, equipmentId: Number(e.target.value) })}>
          <option value={0}>— Todo el parque / no asociado —</option>
          {equipment?.map((e2) => <option key={e2.id} value={e2.id}>{e2.name} — {e2.serial}</option>)}
        </select>
      </Field></div>
      <Field label="Fecha de inicio"><input type="date" className={inputCls} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
      <Field label="Fecha de fin"><input type="date" className={inputCls} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
      <Field label="Coste anual (RD$)"><input type="number" step="0.01" min={0} className={inputCls} value={f.annualCost} onChange={(e) => setF({ ...f, annualCost: e.target.value })} /></Field>
      <Field label="Descripción"><input className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="col-span-2"><Field label="Notas"><input className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      <div className="col-span-2 flex justify-end">
        <Button type="submit" disabled={!f.supplier}>{isEdit ? "Guardar cambios" : "Crear contrato"}</Button>
      </div>
    </form>
  );
}