import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import QRCode from "react-qr-code";
import { RotateCcw, Pencil, Printer, QrCode, FileText, Trash2 } from "lucide-react";
import type { Equipment, WorkOrder } from "@biomed/shared";
import { apiDelete, apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, fmtMoney, humanize, inputCls, Modal, PageHeader } from "../components/ui";
import EquipmentForm from "../components/EquipmentForm";
import Attachments from "../components/Attachments";

interface History {
  equipment: Equipment;
  workOrders: WorkOrder[];
  tests: Array<{ id: number; testedAt: string; method: string; passed: boolean; value: number | null; unit: string | null; standard: string; operator: string }>;
  requests: Array<{ id: number; description: string; status: string; createdAt: string; reportedBy: string }>;
}

export default function EquipmentDetail() {
  const { id } = useParams();
  const eqId = Number(id);
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [woOpen, setWoOpen] = useState(false);
  const [tab, setTab] = useState<"ots" | "tests" | "avisos">("ots");

  const { data: hist, isLoading } = useQuery({
    queryKey: ["equipment", eqId, "history"],
    queryFn: () => apiGet<History>(`/api/equipment/${eqId}/history`),
  });

  const labelUrl = useMemo(
    () => (hist ? `${window.location.origin}/aviso?id=${hist.equipment.id}` : ""),
    [hist]
  );

  const baja = useMutation({
    mutationFn: () => apiDelete(`/api/equipment/${eqId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["equipment"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      window.location.href = "/equipos";
    },
  });

  const reactivar = useMutation({
    mutationFn: () => apiPost(`/api/equipment/${eqId}/reactivate`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["equipment", eqId, "history"] });
      qc.invalidateQueries({ queryKey: ["equipment"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  if (isLoading || !hist) return <p className="text-sm text-slate-400">Cargando…</p>;
  const e = hist.equipment;
  const canEdit = hasRole("admin", "tecnico");

  return (
    <div>
      <PageHeader
        title={e.name}
        subtitle={`${e.brand} ${e.model} · Serie ${e.serial}`}
        actions={
          canEdit && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditOpen(true)}><Pencil size={15} /> Editar</Button>
              {e.status === "baja" ? (
                <Button variant="secondary" onClick={() => confirm("¿Reactivar este equipo (vuelve a operativo)?") && reactivar.mutate()}>
                  <RotateCcw size={15} /> Reactivar
                </Button>
              ) : (
                <Button variant="danger" onClick={() => confirm("Dar de baja este equipo. Su expediente e historial se conservarán (requisito normativo).") && baja.mutate()}>
                  <Trash2 size={15} /> Dar de baja
                </Button>
              )}
            </div>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Ficha técnica">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
              <Info label="Categoría" value={e.category} />
              <Info label="Servicio" value={e.department} />
              <Info label="Ubicación" value={e.location} />
              <Info label="Nº inventario" value={e.inventoryNo ?? "—"} />
              <Info label="Nº serie" value={e.serial} />
              <Info label="GMDN" value={e.gmdn ?? "—"} />
              <Info label="UMDNS (ECRI)" value={e.umdns ?? "—"} />
              <Info label="Proveedor" value={e.provider ?? "—"} />
              <Info label="Adquisición" value={fmtDate(e.purchaseDate)} />
              <Info label="Garantía hasta" value={fmtDate(e.warrantyUntil)} />
              <Info label="Registrado" value={fmtDate(e.createdAt)} />
              <div>
                <dt className="text-xs text-slate-400">Estado / Riesgo</dt>
                <dd className="mt-1 flex gap-1.5"><Badge status={e.status} /><Badge status={e.riskClass}>{`Riesgo ${e.riskClass}`}</Badge></dd>
              </div>
            </dl>
            {e.notes && (
              <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">📝 {e.notes}</p>
            )}
          </Card>

          <Card
            title="Historial"
            actions={
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
                {(["ots", "tests", "avisos"] as const).map((t) => (
                  <button key={t} onClick={() => setTab(t)} className={`rounded-md px-3 py-1 font-medium capitalize transition ${tab === t ? "bg-white shadow text-slate-800" : "text-slate-500 hover:text-slate-700"}`}>
                    {t === "ots" ? "Órdenes" : t === "tests" ? "Verificaciones" : "Avisos"}
                  </button>
                ))}
              </div>
            }
          >
            {tab === "ots" && (
              hist.workOrders.length === 0 ? <EmptyState message="Sin órdenes de trabajo." /> : (
                <ul className="divide-y divide-slate-100">
                  {hist.workOrders.map((wo) => (
                    <li key={wo.id} className="py-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700 capitalize">{humanize(wo.type)}</span>
                        <Badge status={wo.status} />
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{wo.description}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {fmtDate(wo.createdAt)} · {wo.openedBy} · {wo.assignedTo ? `Asignada a ${wo.assignedTo}` : "sin asignar"}
                        {wo.cost != null && ` · ${fmtMoney(wo.cost)}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )
            )}
            {tab === "tests" && (
              hist.tests.length === 0 ? <EmptyState message="Sin verificaciones registradas." /> : (
                <ul className="divide-y divide-slate-100">
                  {hist.tests.map((t) => (
                    <li key={t.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <span className="font-medium capitalize text-slate-700">{humanize(t.method)}</span>
                        <span className="ml-2 text-xs text-slate-400">{t.standard} · {fmtDate(t.testedAt)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        {t.value != null && <span className="text-slate-600">{t.value} {t.unit}</span>}
                        <Badge status={t.passed ? "operativo" : "averiado"}>{t.passed ? "Aprobado" : "No aprobado"}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            )}
            {tab === "avisos" && (
              hist.requests.length === 0 ? <EmptyState message="Sin avisos de avería." /> : (
                <ul className="divide-y divide-slate-100">
                  {hist.requests.map((r) => (
                    <li key={r.id} className="py-2.5 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-700">{r.description}</span>
                        <Badge status={r.status} />
                      </div>
                      <p className="text-xs text-slate-400">{r.reportedBy} · {fmtDate(r.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              )
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Etiqueta QR">
            {labelUrl && (
              <div className="flex flex-col items-center gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <QRCode value={labelUrl} size={150} />
                </div>
                <p className="text-center text-xs text-slate-500">
                  Enfermería escanea y abre un aviso de avería al instante.
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => window.print()}><Printer size={15} /> Imprimir etiqueta</Button>
                </div>
              </div>
            )}
          </Card>

          {canEdit && (
            <Card title="Acciones">
              <div className="flex flex-col gap-2">
                <Button onClick={() => setWoOpen(true)}>Nueva orden de trabajo</Button>
                <Link to={`/equipos/${e.id}/informe`}>
                  <Button variant="secondary" className="w-full justify-center"><FileText size={15} /> Expediente imprimible</Button>
                </Link>
                <Link to={`/avisos?equipo=${e.id}`}><Button variant="secondary" className="w-full justify-center">Ver avisos del equipo</Button></Link>
              </div>
            </Card>
          )}

          {canEdit && (
            <Card title="Adjuntos">
              <Attachments entityType="equipment" entityId={e.id} />
            </Card>
          )}
        </div>
      </div>

      {/* Área imprimible (etiqueta) */}
      <div id="print-area" className="hidden">
        <div className="flex flex-col items-center gap-2 border border-slate-800 p-6 text-center" style={{ width: "340px" }}>
          <QRCode value={labelUrl} size={160} />
          <p className="mt-2 text-sm font-bold">{e.name}</p>
          <p className="text-xs">{e.brand} {e.model}</p>
          <p className="text-xs">Serie: {e.serial} · Inv: {e.inventoryNo ?? "—"}</p>
          <p className="text-xs">Servicio: {e.department} · Ubicación: {e.location}</p>
        </div>
      </div>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Editar equipo" wide>
        <EquipmentForm equipment={e} onDone={() => { setEditOpen(false); qc.invalidateQueries({ queryKey: ["equipment", eqId] }); }} />
      </Modal>
      <Modal open={woOpen} onClose={() => setWoOpen(false)} title="Nueva orden de trabajo">
        <QuickWorkOrder equipmentId={e.id} onDone={() => { setWoOpen(false); qc.invalidateQueries({ queryKey: ["equipment", eqId, "history"] }); }} />
      </Modal>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="mt-1 font-medium text-slate-700">{value}</dd>
    </div>
  );
}

function QuickWorkOrder({ equipmentId, onDone }: { equipmentId: number; onDone: () => void }) {
  const qc = useQueryClient();
  const [type, setType] = useState("correctiva");
  const [priority, setPriority] = useState("media");
  const [description, setDescription] = useState("");

  const mut = useMutation({
    mutationFn: () => apiPost("/api/work-orders", { equipmentId, type, priority, description }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["work-orders"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); onDone(); },
  });

  return (
    <form onSubmit={(ev) => { ev.preventDefault(); mut.mutate(); }} className="space-y-4">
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
      <div className="flex justify-end"><Button type="submit" disabled={mut.isPending || description.length < 5}>Crear OT</Button></div>
    </form>
  );
}