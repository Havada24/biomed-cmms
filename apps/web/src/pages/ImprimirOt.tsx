import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import type { WorkOrderDetail } from "@biomed/shared";
import { apiGet } from "../api";
import { Badge, Button, fmtDate, fmtMoney, humanize } from "../components/ui";

/** Documento imprimible de una orden de trabajo (orden de servicio en papel). */
export default function ImprimirOt() {
  const { id } = useParams();
  const woId = Number(id);

  const { data: wo, isLoading, isError } = useQuery({
    queryKey: ["work-order", woId],
    queryFn: () => apiGet<WorkOrderDetail>(`/api/work-orders/${woId}`),
    enabled: Number.isFinite(woId),
  });

  const { data: pub } = useQuery({
    queryKey: ["settings-public"],
    queryFn: () => apiGet<{ center: { hospitalName: string; hospitalSubtitle: string; regNumber: string; techManager: string } }>("/api/settings/public"),
  });

  if (!Number.isFinite(woId)) return <p className="text-sm text-slate-400">OT no válida.</p>;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to="/ordenes" className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft size={15} /> Volver a órdenes
        </Link>
        <Button onClick={() => window.print()}><Printer size={15} /> Imprimir / PDF</Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-400">Cargando orden…</p>
      ) : isError || !wo ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Orden de trabajo no encontrada.</div>
      ) : (
        <div id="print-area" className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:shadow-none print:p-0">
          <header className="mb-6 flex items-start justify-between border-b-2 border-slate-800 pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                {pub?.center.hospitalName || "Servicio de Electromedicina"}
              </p>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">Orden de trabajo nº {wo.id}</h1>
              <p className="text-sm text-slate-500">Servicio técnico de equipos electromédicos</p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <p>{pub?.center.hospitalSubtitle}</p>
              <p>{pub?.center.regNumber && `Registro: ${pub.center.regNumber}`}</p>
              <p className="mt-1 font-semibold text-slate-700">Fecha de apertura: {fmtDate(wo.createdAt)}</p>
              <p className="mt-1"><Badge status={wo.status}>{humanize(wo.status)}</Badge></p>
            </div>
          </header>

          {/* Datos de la orden */}
          <section className="mb-6 grid grid-cols-2 gap-x-8 gap-y-1.5 text-sm sm:grid-cols-3">
            <Info k="Equipo" v={wo.equipmentName} />
            <Info k="Tipo" v={humanize(wo.type)} />
            <Info k="Prioridad" v={humanize(wo.priority)} />
            <Info k="Origen" v={humanize(wo.source)} />
            <Info k="Abierta por" v={wo.openedBy} />
            <Info k="Asignada a" v={wo.assignedTo ?? "—"} />
            {wo.closedAt && <Info k="Fechada de cierre" v={fmtDate(wo.closedAt)} />}
            {wo.cost != null && <Info k="Coste" v={fmtMoney(wo.cost)} />}
            {wo.hours != null && <Info k="Horas" v={`${wo.hours} h`} />}
          </section>

          {/* Descripción */}
          <section className="mb-6">
            <h2 className="mb-1.5 border-b border-slate-200 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Descripción del trabajo</h2>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{wo.description}</p>
          </section>

          {/* Checklist */}
          <section className="mb-6">
            <h2 className="mb-1.5 border-b border-slate-200 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Checklist de actuación</h2>
            {wo.checklist.length === 0 ? (
              <p className="text-sm text-slate-400">Sin checklist asociado.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 text-slate-500">
                  <tr>
                    <th className="py-1 pr-2 text-xs font-medium">Paso</th>
                    <th className="py-1 pr-2 text-xs font-medium">Realizado</th>
                    <th className="py-1 text-xs font-medium">Observaciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {wo.checklist.map((c) => (
                    <tr key={c.id}>
                      <td className="py-1.5 pr-2 text-slate-700">{c.label}</td>
                      <td className="py-1.5 pr-2">{c.done ? "✔ Sí" : "— No"}</td>
                      <td className="py-1.5 text-slate-500">{c.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Resolución y cierre */}
          <section className="mb-8">
            <h2 className="mb-1.5 border-b border-slate-200 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Resolución y cierre</h2>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{wo.resolution ?? "—"}</p>
          </section>

          {/* Firmas */}
          <footer className="grid grid-cols-2 gap-16">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Técnico responsable</p>
              {wo.signedAt && wo.signedBy ? (
                <>
                  {wo.signatureUrl && wo.signatureUrl.startsWith("data:image") && (
                    <img src={wo.signatureUrl} alt="Firma del técnico" className="mt-2 h-16 object-contain" />
                  )}
                  <p className="pt-1 text-xs font-medium text-slate-700">Firmado por {wo.signedBy} · {fmtDate(wo.signedAt)}</p>
                </>
              ) : (
                <div className="border-b border-slate-400 pt-10" />
              )}
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Responsable del centro</p>
              <div className="border-b border-slate-400 pt-10" />
              <p className="pt-1 text-xs text-slate-500">{pub?.center.techManager ?? "—"}</p>
            </div>
          </footer>

          <p className="mt-8 border-t border-slate-100 pt-3 text-[10px] text-slate-400">
            Documento generado desde Biomed CMMS · UNE-EN 62353 · RD 1616/2009 · ISO 9001
          </p>
        </div>
      )}
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <p className="text-sm">
      <span className="block text-[11px] font-medium uppercase tracking-wide text-slate-400">{k}</span>
      <span className="text-slate-700">{v}</span>
    </p>
  );
}