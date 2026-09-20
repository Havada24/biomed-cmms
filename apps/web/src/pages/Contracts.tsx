import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSignature, Pencil, Plus, Trash2 } from "lucide-react";
import type { Contract, Equipment } from "@biomed/shared";
import { CONTRACT_TYPES } from "@biomed/shared";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, fmtMoney, inputCls, Modal, PageHeader } from "../components/ui";

type ContractList = Contract & { state: "vigente" | "proximo" | "vencido" | "indefinido" };

function daysUntil(end: string | null): number | null {
  if (!end) return null;
  return Math.ceil((new Date(end).getTime() - Date.now()) / (24 * 3600 * 1000));
}

const statusColor: Record<string, string> = { vigente: "operativo", proximo: "proximo", vencido: "averiado", indefinido: "en_espera_pieza" };

export default function Contracts() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canEdit = hasRole("admin", "tecnico");
  const canDelete = hasRole("admin");
  const [createOpen, setCreateOpen] = useState(false);
  const [editFor, setEditFor] = useState<Contract | null>(null);

  const { data: contracts, isLoading } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet<ContractList[]>("/api/contracts"),
  });

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["contracts"] });
    qc.invalidateQueries({ queryKey: ["alerts"] });
  };

  const remove = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/contracts/${id}`),
    onSuccess: inval,
  });

  return (
    <div>
      <PageHeader
        title="Contratos y garantías"
        subtitle="Mantenimiento externo, garantías ampliadas y servicios técnicos con aviso de vencimiento."
        actions={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo contrato</Button>}
      />

      {isLoading ? (
        <p className="text-sm text-slate-400">Cargando…</p>
      ) : !contracts || contracts.length === 0 ? (
        <EmptyState message="Sin contratos registrados." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {contracts.map((c) => {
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

function ContractForm({ defaultValues, onDone }: { defaultValues: Contract | null; onDone: () => void }) {
  const qc = useQueryClient();
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const [f, setF] = useState({
    supplier: defaultValues?.supplier ?? "",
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
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["contracts"] }); onDone(); },
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} className="grid grid-cols-2 gap-4">
      <Field label="Proveedor / empresa" required><input className={inputCls} value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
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
      <Field label="Coste anual (€)"><input type="number" step="0.01" min={0} className={inputCls} value={f.annualCost} onChange={(e) => setF({ ...f, annualCost: e.target.value })} /></Field>
      <Field label="Descripción"><input className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="col-span-2"><Field label="Notas"><input className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      <div className="col-span-2 flex justify-end">
        <Button type="submit" disabled={!f.supplier}>{isEdit ? "Guardar cambios" : "Crear contrato"}</Button>
      </div>
    </form>
  );
}