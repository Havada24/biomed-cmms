import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AuditLog, Paged } from "@biomed/shared";
import { apiGet } from "../api";
import { Card, EmptyState, humanize, PageHeader, Pagination } from "../components/ui";

const ENTITY_LABELS: Record<string, string> = {
  equipment: "Equipo",
  work_order: "Orden de trabajo",
  request: "Aviso",
  test: "Verificación",
  pm_schedule: "Plan PM",
  part: "Repuesto",
  contract: "Contrato",
  user: "Usuario",
  test_template: "Plantilla",
  verificacion: "Certificado",
  calibracion: "Certificado",
};

export default function Audit() {
  const [entity, setEntity] = useState<string>("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["audit", entity, q, page],
    queryFn: () =>
      apiGet<Paged<AuditLog>>(
        `/api/audit?page=${page}&pageSize=50${entity ? `&entityType=${entity}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`
      ),
  });

  const log = data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Auditoría del sistema"
        subtitle="Registro inmutable de acciones: firmas, cierres de OT, cambios y generación de certificados (ISO 9001 / RD 1616/2009)."
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          <option value="">Todas las entidades</option>
          {Object.entries(ENTITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" placeholder="Buscar por actor, acción o detalle…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-400">Cargando…</p>
      ) : log.length === 0 ? (
        <EmptyState message="Sin entradas de auditoría con ese filtro." />
      ) : (
        <Card>
          <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Usuario</th>
                <th className="px-3 py-2">Acción</th>
                <th className="px-3 py-2">Entidad</th>
                <th className="px-3 py-2">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {log.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">{new Date(l.createdAt).toLocaleString("es-ES")}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{l.actor}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{humanize(l.action)}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {l.entityType ? `${ENTITY_LABELS[l.entityType] ?? l.entityType}${l.entityId ? ` #${l.entityId}` : ""}` : "—"}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{l.details ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {data && <Pagination page={data.page} total={data.total} pageSize={data.pageSize} onChange={setPage} />}
        </Card>
      )}
    </div>
  );
}