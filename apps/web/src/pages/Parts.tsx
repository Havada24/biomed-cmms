import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Minus, PackagePlus, Pencil, Plus, ShoppingCart, Trash2, Truck, XCircle } from "lucide-react";
import type { Equipment, Part, PartUsage, PurchaseOrder, Supplier, WorkOrder, Paged } from "@biomed/shared";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, fmtMoney, inputCls, Modal, PageHeader, Pagination } from "../components/ui";
import { SortableTh, type SortDir } from "../components/useSortableRows";
import { useToast } from "../components/Toast";

type PartWithLow = Part & { lowStock: boolean };
type PartsPage = Paged<PartWithLow> & { lowTotal: number };

const PAGE_SIZE = 25;
const SORTABLE_COLS = ["name", "category", "stock", "minStock", "unitCost", "location"];

export default function Parts() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canEdit = hasRole("admin", "tecnico");
  const canDelete = hasRole("admin");
  const [filter, setFilter] = useState<"" | "low">("");
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<string | null>("name");
  const [dir, setDir] = useState<SortDir>("asc");
  const [createOpen, setCreateOpen] = useState(false);
  const [editFor, setEditFor] = useState<Part | null>(null);
  const [opsFor, setOpsFor] = useState<PartWithLow | null>(null); // uso / reposición
  const [historyFor, setHistoryFor] = useState<Part | null>(null);

  // Los cambios de filtro/orden vuelven a la primera página
  useEffect(() => {
    setPage(1);
  }, [filter, sortKey, dir]);

  const toggleSort = (k: string) => {
    if (sortKey === k) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setDir("asc");
    }
  };

  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (filter) params.set("low", "true");
  if (sortKey && SORTABLE_COLS.includes(sortKey)) {
    params.set("sort", sortKey);
    params.set("dir", dir);
  }

  const { data, isLoading } = useQuery({
    queryKey: ["parts", params.toString()],
    queryFn: () => apiGet<PartsPage>(`/api/parts?${params.toString()}`),
  });

  const partRows = data?.items ?? [];
  const total = data?.total ?? 0;
  const lowTotal = data?.lowTotal ?? 0;

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["parts"] });
    qc.invalidateQueries({ queryKey: ["alerts"] });
  };

  const remove = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/parts/${id}`),
    onSuccess: () => {
      inval();
      toast.success("Repuesto eliminado");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo eliminar el repuesto"),
  });

  return (
    <div>
      <PageHeader
        title="Stock de repuestos"
        subtitle={`${total} repuestos en el resultado · piezas y consumibles por equipo.`}
        actions={
          canEdit && (
            <div className="flex gap-2">
              <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo repuesto</Button>
            </div>
          )
        }
      />

      <div className="mb-4 flex gap-2">
        <button onClick={() => setFilter("")} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter === "" ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-300 hover:bg-slate-50"}`}>Todos</button>
        <button onClick={() => setFilter("low")} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter === "low" ? "bg-rose-600 text-white" : "bg-white text-rose-600 border border-rose-300 hover:bg-rose-50"}`}>
          ⚠ Bajo mínimo ({lowTotal})
        </button>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando…</p>
      ) : partRows.length === 0 ? (
        <EmptyState
          message="Sin repuestos que mostrar."
          action={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo repuesto</Button>}
        />
      ) : (
        <Card>
          <div className="max-h-[65vh] overflow-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <tr>
                <SortableTh k="name" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-3 py-2 text-left">Repuesto</SortableTh>
                <SortableTh k="category" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-3 py-2 text-left">Categoría</SortableTh>
                <SortableTh k="stock" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-3 py-2 text-left">Stock</SortableTh>
                <SortableTh k="minStock" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-3 py-2 text-left">Mínimo</SortableTh>
                <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Estado</th>
                <SortableTh k="unitCost" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-3 py-2 text-left">Coste ud.</SortableTh>
                <SortableTh k="location" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-3 py-2 text-left">Ubicación</SortableTh>
                <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {partRows.map((p) => (
                <tr key={p.id} className={p.lowStock ? "bg-rose-50/40" : ""}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-800">{p.name}</div>
                    {p.partNumber && <div className="font-mono text-xs text-slate-400">{p.partNumber}</div>}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{p.category}</td>
                  <td className="px-3 py-2 font-semibold text-slate-800">{p.stock} {p.unit}</td>
                  <td className="px-3 py-2 text-slate-500">{p.minStock} {p.unit}</td>
                  <td className="px-3 py-2">
                    <Badge status={p.stock === 0 ? "averiado" : p.lowStock ? "proximo" : "operativo"}>
                      {p.stock === 0 ? "Agotado" : p.lowStock ? "Bajo mínimo" : "En stock"}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{p.unitCost != null ? fmtMoney(p.unitCost) : "—"}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{p.location ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      {canEdit && (
                        <>
                          <button title="Registrar uso / reponer" onClick={() => setOpsFor(p)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-blue-600">
                            <Minus size={13} />
                          </button>
                          <button title="Historial de consumos" onClick={() => setHistoryFor(p)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-blue-600">
                            <History size={13} />
                          </button>
                          <button title="Editar" onClick={() => setEditFor(p)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-blue-600">
                            <Pencil size={13} />
                          </button>
                        </>
                      )}
                      {canDelete && (
                        <button title="Eliminar" onClick={() => confirm(`¿Eliminar ${p.name}?`) && remove.mutate(p.id)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <Pagination page={page} total={total} pageSize={PAGE_SIZE} onChange={setPage} />
        </Card>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo repuesto">
        <PartForm defaultValues={null} onDone={() => { setCreateOpen(false); inval(); }} />
      </Modal>
      <Modal open={Boolean(editFor)} onClose={() => setEditFor(null)} title={`Editar repuesto — ${editFor?.name ?? ""}`}>
        {editFor && <PartForm defaultValues={editFor} onDone={() => { setEditFor(null); inval(); }} />}
      </Modal>
      <Modal open={Boolean(opsFor)} onClose={() => setOpsFor(null)} title={`Operaciones de stock — ${opsFor?.name ?? ""}`}>
        {opsFor && <OpsForm part={opsFor} onDone={() => { setOpsFor(null); inval(); }} />}
      </Modal>
      <Modal open={Boolean(historyFor)} onClose={() => setHistoryFor(null)} title={`Historial — ${historyFor?.name ?? ""}`} wide>
        {historyFor && <UsageHistory part={historyFor} />}
      </Modal>

      <div className="mt-8">
        <PurchaseOrdersSection canEdit={canEdit} />
      </div>
    </div>
  );
}

function PartForm({ defaultValues, onDone }: { defaultValues: Part | null; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    name: defaultValues?.name ?? "",
    partNumber: defaultValues?.partNumber ?? "",
    category: defaultValues?.category ?? "",
    stock: defaultValues?.stock != null ? String(defaultValues.stock) : "0",
    minStock: defaultValues?.minStock != null ? String(defaultValues.minStock) : "1",
    unitCost: defaultValues?.unitCost != null ? String(defaultValues.unitCost) : "",
    unit: defaultValues?.unit ?? "ud",
    location: defaultValues?.location ?? "",
    notes: defaultValues?.notes ?? "",
  });
  const isEdit = Boolean(defaultValues);
  const mut = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        partNumber: f.partNumber || null,
        category: f.category,
        stock: Number(f.stock) || 0,
        minStock: Number(f.minStock) || 0,
        unitCost: f.unitCost === "" ? null : Number(f.unitCost),
        unit: f.unit || "ud",
        location: f.location || null,
        notes: f.notes || null,
      };
      return isEdit ? apiPut(`/api/parts/${defaultValues!.id}`, body) : apiPost("/api/parts", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["parts"] });
      toast.success(isEdit ? "Repuesto actualizado" : "Repuesto creado");
      onDone();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Error al guardar el repuesto"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} className="grid grid-cols-2 gap-4">
      <Field label="Nombre" required><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Nº de pieza"><input className={inputCls} value={f.partNumber} onChange={(e) => setF({ ...f, partNumber: e.target.value })} /></Field>
      <Field label="Categoría" required><input className={inputCls} placeholder="Baterías, sensores…" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
      <Field label="Ubicación"><input className={inputCls} placeholder="Taller A1…" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
      <Field label="Stock actual" required><input type="number" min={0} className={inputCls} value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></Field>
      <Field label="Mínimo de reposición" required><input type="number" min={0} className={inputCls} value={f.minStock} onChange={(e) => setF({ ...f, minStock: e.target.value })} /></Field>
      <Field label="Coste unitario (RD$)"><input type="number" step="0.01" min={0} className={inputCls} value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: e.target.value })} /></Field>
      <Field label="Unidad"><input className={inputCls} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field>
      <div className="col-span-2"><Field label="Notas"><input className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      <div className="col-span-2 flex justify-end">
        <Button type="submit" disabled={!f.name || !f.category}>{isEdit ? "Guardar cambios" : "Crear repuesto"}</Button>
      </div>
    </form>
  );
}

function OpsForm({ part, onDone }: { part: PartWithLow; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: wos } = useQuery({ queryKey: ["work-orders"], queryFn: () => apiGet<Paged<WorkOrder>>("/api/work-orders") });
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const [kind, setKind] = useState<"uso" | "restock">("uso");
  const [qty, setQty] = useState("1");
  const [workOrderId, setWorkOrderId] = useState(0);
  const [equipmentId, setEquipmentId] = useState(0);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => {
      const n = Math.max(1, Math.floor(Number(qty) || 1));
      if (kind === "uso") {
        return apiPost(`/api/parts/${part.id}/usage`, { qty: n, workOrderId: workOrderId || null, equipmentId: equipmentId || null, note: note || null });
      }
      return apiPost(`/api/parts/${part.id}/restock`, { qty: n });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["parts"] });
      qc.invalidateQueries({ queryKey: ["alerts"] });
      toast.success(kind === "uso" ? "Consumo registrado" : "Reposición registrada");
      onDone();
    },
    onError: (e) => { setErr(e instanceof Error ? e.message : "Error"); toast.error(e instanceof Error ? e.message : "Error al registrar la operación"); },
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} className="space-y-4">
      <div className="flex gap-2">
        <button type="button" onClick={() => setKind("uso")} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${kind === "uso" ? "bg-slate-800 text-white" : "bg-white border border-slate-300 text-slate-600"}`}>
          <Minus size={13} className="mr-1 inline" /> Consumo
        </button>
        <button type="button" onClick={() => setKind("restock")} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${kind === "restock" ? "bg-slate-800 text-white" : "bg-white border border-slate-300 text-slate-600"}`}>
          <PackagePlus size={13} className="mr-1 inline" /> Reposición
        </button>
      </div>
      <p className="text-sm text-slate-500">
        Stock actual: <b>{part.stock} {part.unit}</b> · mínimo {part.minStock} {part.unit}
      </p>
      <Field label={kind === "uso" ? "Cantidad consumida" : "Cantidad a reponer"} required>
        <input type="number" min={1} className={inputCls} value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      {kind === "uso" && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Field label="OT vinculada (opcional)">
              <select className={inputCls} value={workOrderId} onChange={(e) => setWorkOrderId(Number(e.target.value))}>
                <option value={0}>— Sin OT —</option>
                {wos?.items.map((w) => <option key={w.id} value={w.id}>#{w.id} {w.equipmentName}</option>)}
              </select>
            </Field>
            <Field label="Equipo (opcional)">
              <select className={inputCls} value={equipmentId} onChange={(e) => setEquipmentId(Number(e.target.value))}>
                <option value={0}>— Sin equipo —</option>
                {equipment?.map((e2) => <option key={e2.id} value={e2.id}>{e2.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Nota"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo del consumo…" /></Field>
        </>
      )}
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={mut.isPending || !qty}>{kind === "uso" ? "Registrar consumo" : "Registrar reposición"}</Button>
      </div>
    </form>
  );
}

function UsageHistory({ part }: { part: Part }) {
  const { data: usages, isLoading } = useQuery({
    queryKey: ["parts", part.id, "usages"],
    queryFn: () => apiGet<PartUsage[]>(`/api/parts/${part.id}/usages`),
  });
  if (isLoading) return <p className="text-sm text-slate-400">Cargando…</p>;
  if (!usages || usages.length === 0) return <EmptyState message="Sin consumos registrados para este repuesto." />;
  return (
    <div className="overflow-x-auto">
    <table className="w-full text-left text-sm">
      <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
        <tr><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Cantidad</th><th className="px-3 py-2">OT</th><th className="px-3 py-2">Operador</th><th className="px-3 py-2">Nota</th></tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {usages.map((u) => (
          <tr key={u.id}>
            <td className="px-3 py-2 text-slate-500">{fmtDate(u.usedAt)}</td>
            <td className="px-3 py-2 font-semibold text-slate-800">-{u.qty} {part.unit}</td>
            <td className="px-3 py-2 text-slate-600">{u.workOrderId ? `#${u.workOrderId}` : "—"}</td>
            <td className="px-3 py-2 text-slate-600">{u.operator}</td>
            <td className="px-3 py-2 text-xs text-slate-500">{u.note ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

// ── Pedidos de compra de repuestos ──────────────────────────────────
function PurchaseOrdersSection({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [receiveQty, setReceiveQty] = useState<Record<number, string>>({});
  const { data: pos } = useQuery({
    queryKey: ["purchase-orders"],
    queryFn: () => apiGet<Paged<PurchaseOrder>>("/api/purchase-orders?page=1&pageSize=50"),
  });

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["purchase-orders"] });
    qc.invalidateQueries({ queryKey: ["parts"] });
    qc.invalidateQueries({ queryKey: ["alerts"] });
  };

  const receive = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty?: number }) => apiPost(`/api/purchase-orders/${id}/receive`, qty != null ? { qty } : {}),
    onSuccess: () => { inval(); toast.success("Recepcionado: el stock se ha actualizado"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Error al recibir el pedido"),
  });
  const cancel = useMutation({
    mutationFn: (id: number) => apiPost(`/api/purchase-orders/${id}/cancel`),
    onSuccess: () => { inval(); toast.success("Pedido cancelado"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Error al cancelar el pedido"),
  });

  const items = pos?.items ?? [];

  const doReceive = (po: PurchaseOrder) => {
    const raw = Math.floor(Number(receiveQty[po.id]));
    const pending = po.qty - po.receivedQty;
    // Sin cantidad escrita (o ≥ pendiente) → recepción total; si no, parcial.
    receive.mutate({ id: po.id, qty: raw > 0 && raw < pending ? raw : undefined });
  };

  return (
    <Card
      title={`Pedidos de compra (${items.filter((p) => p.state === "pedido" || p.state === "recibido_parcial").length} pendientes)`}
      actions={<ShoppingCart size={15} className="text-slate-300" />}
    >
      <p className="mb-3 text-xs text-slate-500">
        Genera una orden cuando un repuesto está bajo mínimo; al <b>recibir</b> el pedido, el stock sube automáticamente y queda
        auditado (trazabilidad ISO 9001).
      </p>
      {canEdit && (
        <div className="mb-3">
          <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo pedido</Button>
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState message="Sin pedidos de compra. Crea uno para reponer stock bajo mínimo." action={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo pedido</Button>} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Pedido</th>
                <th className="px-3 py-2">Repuesto</th>
                <th className="px-3 py-2">Proveedor</th>
                <th className="px-3 py-2">Cant.</th>
                <th className="px-3 py-2">C. coste</th>
                <th className="px-3 py-2">Precio ud.</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Solicitado</th>
                <th className="px-3 py-2">Fecha</th>
                {canEdit && <th className="px-3 py-2 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((po) => (
                <tr key={po.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono text-xs text-slate-500">{po.poNumber}</td>
                  <td className="px-3 py-2 font-medium text-slate-700">{po.partName}</td>
                  <td className="px-3 py-2 text-slate-600">{po.supplierName ?? "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{po.receivedQty > 0 ? `${po.receivedQty}/${po.qty}` : po.qty}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{po.costCenter ?? "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{po.unitPrice != null ? fmtMoney(po.unitPrice) : "—"}</td>
                  <td className="px-3 py-2">
                    <Badge status={po.state === "recibido" ? "operativo" : po.state === "pedido" ? "proximo" : po.state === "recibido_parcial" ? "proximo" : "averiado"}>
                      {po.state === "pedido" ? "Pendiente" : po.state === "recibido" ? "Recibido" : po.state === "recibido_parcial" ? "Parcial" : "Cancelado"}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{po.requestedBy}</td>
                  <td className="px-3 py-2 text-slate-500">{fmtDate(po.createdAt)}</td>
                  {canEdit && (
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-1">
                        {(po.state === "pedido" || po.state === "recibido_parcial") && (
                          <>
                            <input
                              value={receiveQty[po.id] ?? ""}
                              onChange={(e) => setReceiveQty((m) => ({ ...m, [po.id]: e.target.value }))}
                              placeholder={po.receivedQty > 0 ? `Quedan ${po.qty - po.receivedQty}` : "Cant."}
                              className="w-14 rounded-lg border border-slate-200 px-2 py-1 text-center text-xs"
                              title="Cantidad a recibir (vacío = total)"
                            />
                            <button title="Recepcionar (sube stock)" onClick={() => doReceive(po)} className="rounded-lg border border-emerald-300 p-1.5 text-emerald-600 hover:bg-emerald-50">
                              <Truck size={13} />
                            </button>
                            <button title="Cancelar pedido" onClick={() => confirm(`¿Cancelar el pedido ${po.poNumber}?`) && cancel.mutate(po.id)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                              <XCircle size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo pedido de compra">
        <PurchaseOrderForm onDone={() => { setCreateOpen(false); inval(); }} />
      </Modal>
    </Card>
  );
}

function PurchaseOrderForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: parts } = useQuery({
    queryKey: ["parts"],
    queryFn: () => apiGet<PartWithLow[]>("/api/parts"),
  });
  const { data: suppliers } = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => apiGet<Paged<Supplier>>("/api/suppliers?page=1&pageSize=200"),
  });
  const [partId, setPartId] = useState(0);
  const [qty, setQty] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [supplierId, setSupplierId] = useState(0);
  const [costCenter, setCostCenter] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const part = parts?.find((p) => p.id === partId);

  const create = useMutation({
    mutationFn: () =>
      apiPost("/api/purchase-orders", {
        partId,
        qty: Math.max(1, Math.floor(Number(qty) || 1)),
        unitPrice: unitPrice === "" ? null : Number(unitPrice),
        supplierId: supplierId || null,
        costCenter: costCenter || null,
        expectedDate: expectedDate || null,
        notes: notes || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast.success("Pedido de compra creado");
      onDone();
    },
    onError: (e) => { setErr(e instanceof Error ? e.message : "Error"); toast.error(e instanceof Error ? e.message : "Error al crear el pedido"); },
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-4">
      <Field label="Repuesto" required>
        <select className={inputCls} value={partId} onChange={(e) => {
          const id = Number(e.target.value);
          setPartId(id);
          const p = parts?.find((x) => x.id === id);
          if (p && unitPrice === "") setUnitPrice(p.unitCost != null ? String(p.unitCost) : "");
        }}>
          <option value={0}>— Selecciona —</option>
          {parts?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · stock {p.stock} {p.unit} {p.lowStock ? "⚠" : ""}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Cantidad" required>
          <input type="number" min={1} className={inputCls} value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
        <Field label="Precio unitario (RD$)">
          <input type="number" step="0.01" min={0} className={inputCls} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} placeholder={part?.unitCost != null ? String(part.unitCost) : "0.00"} />
        </Field>
      </div>
      <Field label="Proveedor (ERP)">
        <select className={inputCls} value={supplierId} onChange={(e) => setSupplierId(Number(e.target.value))}>
          <option value={0}>— Sin proveedor —</option>
          {suppliers?.items.filter((s) => s.active).map((s) => (
            <option key={s.id} value={s.id}>{s.name} · {s.cif}</option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Centro de coste / servicio presupuestario">
          <input className={inputCls} value={costCenter} onChange={(e) => setCostCenter(e.target.value)} placeholder="Ej. Cardiología" />
        </Field>
        <Field label="Fecha prevista de entrega">
          <input type="date" className={inputCls} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Notas">
        <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Referencia de compra, incoterm, plazos…" />
      </Field>
      {part && part.lowStock && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
          Este repuesto está bajo mínimo (stock {part.stock} {part.unit} &lt; mínimo {part.minStock}). Revisa la cantidad a pedir.
        </p>
      )}
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={!partId || create.isPending}>Crear pedido</Button>
      </div>
    </form>
  );
}