import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Plus, XCircle } from "lucide-react";
import type { Equipment, ServiceRequest } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader, Pagination } from "../components/ui";
import { useToast } from "../components/Toast";

const PAGE_SIZE = 25;
type RequestsPage = { items: ServiceRequest[]; total: number; page: number; pageSize: number };

export default function Requests() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const preset = params.get("equipo");
  const [createOpen, setCreateOpen] = useState(false);
  const [defEq, setDefEq] = useState<number | null>(preset ? Number(preset) : null);
  const [page, setPage] = useState(1);

  // Paginado en SQL (patrón legacy del proyecto): el servidor devuelve
  // { items, total, page, pageSize } y la página no carga el histórico entero.
  const { data } = useQuery({
    queryKey: ["requests", page],
    queryFn: () => apiGet<RequestsPage>(`/api/requests?page=${page}&pageSize=${PAGE_SIZE}`),
    placeholderData: (prev) => prev,
  });
  const requests = data?.items ?? [];
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });

  const convert = useMutation({
    mutationFn: (id: number) => apiPost(`/api/requests/${id}/convert`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["work-orders"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Aviso convertido en orden de trabajo");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo convertir el aviso"),
  });
  const create = useMutation({
    mutationFn: (body: unknown) => apiPost("/api/requests", body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); toast.success("Aviso registrado"); setCreateOpen(false); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo registrar el aviso"),
  });
  const canConvert = hasRole("admin", "tecnico");

  return (
    <div>
      <PageHeader
        title="Avisos de avería"
        subtitle="Incidencias reportadas por el personal sanitario (también vía QR)."
        actions={<Button onClick={() => { setDefEq(preset ? Number(preset) : null); setCreateOpen(true); }}><Plus size={16} /> Nuevo aviso</Button>}
      />

      {!data || requests.length === 0 ? (
        <EmptyState message="No hay avisos registrados." action={<Button onClick={() => { setDefEq(preset ? Number(preset) : null); setCreateOpen(true); }}><Plus size={16} /> Nuevo aviso</Button>} />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/equipos/${r.equipmentId}`} className="font-medium text-blue-700 hover:underline">{r.equipmentName}</Link>
                  <Badge status={r.status} />
                  <span className="text-xs text-slate-400">{fmtDate(r.createdAt)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-600">{r.description}</p>
                <p className="mt-1 text-xs text-slate-400">Reportado por: {r.reportedBy}</p>
                {r.workOrderId && <p className="mt-1 text-xs text-indigo-600">→ Vinculado a OT #{r.workOrderId}</p>}
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                {canConvert && (r.status === "abierto" || r.status === "convertido") && (
                  <Button variant="secondary" onClick={() => convert.mutate(r.id)} disabled={!!r.workOrderId} className="!px-2 !py-1 text-xs">
                    <ArrowRight size={13} /> {r.workOrderId ? "Convertida" : "Convertir en OT"}
                  </Button>
                )}
                {r.status === "abierto" && (
                  <Button variant="ghost" className="!px-2 !py-1 text-xs text-rose-600" onClick={() => apiPost(`/api/requests/${r.id}/close`).then(() => { qc.invalidateQueries({ queryKey: ["requests"] }); toast.success("Aviso cerrado"); }).catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cerrar el aviso"))}>
                    <XCircle size={13} /> Cerrar
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} total={data?.total ?? 0} pageSize={PAGE_SIZE} onChange={setPage} />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo aviso de avería">
        <CreateForm equipment={equipment ?? []} defEq={defEq} onDone={(body) => create.mutate(body)} />
      </Modal>
    </div>
  );
}

function CreateForm({ equipment, defEq, onDone }: { equipment: Equipment[]; defEq: number | null; onDone: (body: unknown) => void }) {
  const [equipmentId, setEquipmentId] = useState(defEq && equipment.some((e) => e.id === defEq) ? defEq : equipment[0]?.id ?? 0);
  const [description, setDescription] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onDone({ equipmentId, description }); }} className="space-y-4">
      <Field label="Equipo" required>
        <select className={inputCls} value={equipmentId} onChange={(e) => setEquipmentId(Number(e.target.value))}>
          {equipment.map((e) => <option key={e.id} value={e.id}>{e.name} — {e.department}</option>)}
        </select>
      </Field>
      <p className="text-xs text-slate-500">Se registrará como reportado por tu usuario de sesión.</p>
      <Field label="Descripción de la incidencia" required>
        <textarea className={inputCls} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="flex justify-end"><Button type="submit" disabled={description.length < 5}>Registrar aviso</Button></div>
    </form>
  );
}