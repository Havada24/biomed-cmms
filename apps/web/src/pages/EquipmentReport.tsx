import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import type { EquipmentReport, WorkOrder } from "@biomed/shared";
import { apiGet } from "../api";
import { Badge, Button, fmtDate, fmtMoney, humanize } from "../components/ui";

export default function EquipmentReportPage() {
  const { id } = useParams();
  const eqId = Number(id);
  const { data: report, isLoading } = useQuery({
    queryKey: ["equipment", eqId, "report"],
    queryFn: () => apiGet<EquipmentReport>(`/api/equipment/${eqId}/report`),
  });

  if (isLoading || !report) {
    return <div className="text-sm text-slate-400">Generando expediente…</div>;
  }

  const e = report.equipment;
  const pending = report.workOrders.filter((w) => !["completada", "cancelada"].includes(w.status));

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to={`/equipos/${e.id}`} className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft size={15} /> Volver al equipo
        </Link>
        <Button onClick={() => window.print()}><Printer size={15} /> Imprimir / PDF</Button>
      </div>

      <div id="print-area" className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:shadow-none print:p-0">
        {/* Cabecera */}
        <header className="mb-8 flex items-start justify-between border-b-2 border-slate-800 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Servicio de Electromedicina</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Expediente técnico de equipo</h1>
            <p className="text-sm text-slate-500">Informe de auditoría · mantenimiento y verificaciones</p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p><b className="text-slate-700">Hospital de Demostración</b></p>
            <p>Emitido: {fmtDate(new Date().toISOString())}</p>
            <p className="font-mono">Inv.: {e.inventoryNo ?? "—"}</p>
          </div>
        </header>

        {/* Datos del equipo */}
        <section className="mb-6 grid grid-cols-2 gap-x-8 gap-y-2 text-sm md:grid-cols-4">
          <Dtv label="Equipo" value={`${e.name}`} />
          <Dtv label="Marca / Modelo" value={`${e.brand} ${e.model}`} />
          <Dtv label="Nº serie" value={e.serial} mono />
          <Dtv label="Categoría" value={e.category} />
          <Dtv label="Servicio" value={e.department} />
          <Dtv label="Ubicación" value={e.location} />
          <Dtv label="Clase de riesgo" value={`Riesgo ${e.riskClass}`} />
          <Dtv label="Estado" value={humanize(e.status)} />
          <Dtv label="GMDN" value={e.gmdn ?? "—"} />
          <Dtv label="UMDNS (ECRI)" value={e.umdns ?? "—"} />
          <Dtv label="Proveedor" value={e.provider ?? "—"} />
          <Dtv label="Garantía hasta" value={fmtDate(e.warrantyUntil)} />
        </section>

        {/* Resumen */}
        <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <SumCard label="Coste total mantenimiento" value={fmtMoney(report.totals.cost)} />
          <SumCard label="Horas de intervención" value={`${report.totals.hours} h`} />
          <SumCard label="Última intervención" value={fmtDate(report.totals.lastWorkAt)} />
          <SumCard label="Próxima revisión PM" value={fmtDate(report.totals.nextPmDue)} />
        </section>

        {/* Plan de mantenimiento */}
        <section className="mb-6">
          <SectionTitle>Plan de mantenimiento preventivo</SectionTitle>
          {report.pm.length === 0 ? (
            <p className="text-sm text-slate-400">Sin plan PM asignado.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-1.5">Plan</th>
                  <th className="py-1.5">Periodicidad</th>
                  <th className="py-1.5">Última ejecución</th>
                  <th className="py-1.5">Próxima</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.pm.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 font-medium text-slate-700">{p.title}</td>
                    <td className="py-2 text-slate-600">{p.intervalDays} días</td>
                    <td className="py-2 text-slate-600">{fmtDate(p.lastRun)}</td>
                    <td className="py-2 text-slate-600">{fmtDate(p.nextDue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Órdenes de trabajo */}
        <section className="mb-6">
          <SectionTitle>
            Órdenes de trabajo ({report.workOrders.length})
            {pending.length > 0 && <span className="ml-2 font-normal text-amber-600">· {pending.length} abiertas</span>}
          </SectionTitle>
          {report.workOrders.length === 0 ? (
            <p className="text-sm text-slate-400">Sin órdenes registradas.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-1.5">Fecha</th>
                  <th className="py-1.5">Tipo</th>
                  <th className="py-1.5">Descripción / Resolución</th>
                  <th className="py-1.5">Estado</th>
                  <th className="py-1.5 text-right">Coste</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.workOrders.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2 whitespace-nowrap text-slate-600">{fmtDate(w.createdAt)}</td>
                    <td className="py-2 capitalize text-slate-700">{humanize(w.type)}</td>
                    <td className="py-2 text-slate-600">
                      {w.description}
                      {w.resolution && <span className="mt-0.5 block text-xs text-slate-400">→ {w.resolution}</span>}
                    </td>
                    <td className="py-2"><Badge status={w.status} /></td>
                    <td className="py-2 text-right text-slate-600">{fmtMoney(w.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Verificaciones */}
        <section className="mb-6">
          <SectionTitle>Verificaciones de seguridad eléctrica y funcionales (IEC/EN 62353)</SectionTitle>
          {report.tests.length === 0 ? (
            <p className="text-sm text-slate-400">Sin verificaciones registradas.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-1.5">Fecha</th>
                  <th className="py-1.5">Prueba</th>
                  <th className="py-1.5">Valor medido</th>
                  <th className="py-1.5">Analizador</th>
                  <th className="py-1.5">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.tests.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 whitespace-nowrap text-slate-600">{fmtDate(t.testedAt)}</td>
                    <td className="py-2 capitalize text-slate-700">{humanize(t.method)}</td>
                    <td className="py-2 text-slate-600">{t.value != null ? `${t.value} ${t.unit ?? ""}` : "—"}</td>
                    <td className="py-2 text-slate-600">{t.testerBrand} {t.testerModel}</td>
                    <td className="py-2">
                      {t.passed ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Aprobado</span>
                      ) : (
                        <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">No aprobado</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Avisos */}
        {report.requests.length > 0 && (
          <section className="mb-6">
            <SectionTitle>Avisos de avería reportados ({report.requests.length})</SectionTitle>
            <ul className="divide-y divide-slate-100 text-sm">
              {report.requests.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2">
                  <span className="text-slate-600">{r.description} <span className="text-xs text-slate-400">· {r.reportedBy}</span></span>
                  <Badge status={r.status} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Firma */}
        <footer className="mt-10 grid grid-cols-2 gap-8 border-t border-slate-200 pt-6 text-xs text-slate-500">
          <div>
            <p className="mb-1 font-medium text-slate-700">Responsable de electromedicina</p>
            <p className="border-b border-slate-300 pb-2">Firma y sello</p>
          </div>
          <div>
            <p className="mb-1 font-medium text-slate-700">Fecha</p>
            <p className="border-b border-slate-300 pb-2">____________</p>
          </div>
        </footer>
      </div>
    </div>
  );
}

function Dtv({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`font-medium text-slate-800 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

function SumCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-lg font-bold text-slate-800">{value}</p>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 border-b border-slate-200 pb-1 text-sm font-bold uppercase tracking-wide text-slate-700">{children}</h2>;
}