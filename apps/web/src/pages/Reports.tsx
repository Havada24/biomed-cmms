import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, BarChart3, Boxes, CheckCircle2, ClipboardCheck, Clock, DollarSign, FileCheck2, Gauge, Printer, ShieldAlert, Wrench } from "lucide-react";
import type { AnualRd1616, CostPerEquipment, FiabilidadRow, Reports } from "@biomed/shared";
import { apiGet } from "../api";
import { Badge, Card, EmptyState, fmtMoney, PageHeader } from "../components/ui";

function BarChart({ points, value, label }: { points: Array<{ label: string; completadas: number; coste: number; horas: number }>; value: keyof { completadas: number; coste: number; horas: number }; label: string }) {
  const max = Math.max(1, ...points.map((p) => Number(p[value])));
  const isMoney = value === "coste";
  return (
    <div>
      <div className="flex h-40 items-end gap-2">
        {points.map((p) => (
          <div key={p.label} className="flex flex-1 flex-col items-center gap-1">
            <span className="text-[11px] font-semibold text-slate-600">{isMoney ? Math.round(Number(p[value])).toLocaleString("es-ES") : Number(p[value])}</span>
            <div
              className={`w-full rounded-t-lg transition-all ${isMoney ? "bg-emerald-400" : "bg-blue-500"}`}
              style={{ height: `${Math.max(2, (Number(p[value]) / max) * 100)}%` }}
            />
            <span className="text-[10px] uppercase text-slate-400">{p.label}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-slate-400">{label}</p>
    </div>
  );
}

function HorizontalBars({ rows }: { rows: Array<{ service: string; ots: number; coste: number; averias: number }> }) {
  const max = Math.max(1, ...rows.map((r) => r.ots));
  return (
    <div className="space-y-3">
      {rows.length === 0 && <p className="text-sm text-slate-400">Sin datos de servicios.</p>}
      {rows.map((r) => (
        <div key={r.service}>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">{r.service}</span>
            <span className="text-slate-400">{r.ots} OT · {fmtMoney(r.coste)} · {r.averias} averías</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(r.ots / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Reports() {
  const { data, isLoading } = useQuery({ queryKey: ["reports"], queryFn: () => apiGet<Reports>("/api/reports") });

  if (isLoading || !data) return <p className="text-sm text-slate-400">Calculando indicadores…</p>;

  const { byMonth, byService, cumplimientoPm, totals } = data;

  return (
    <div id="print-area">
      <PageHeader
        title="Informes"
        subtitle="Indicadores de mantenimiento y cumplimiento del plan. Al acabar, usa el botón para imprimir/PDF."
        actions={<button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"><Printer size={15} /> Imprimir / PDF</button>}
      />

      <Link
        to="/informe-visita"
        className="mb-6 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition hover:border-blue-300"
      >
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-blue-50 text-blue-600"><ClipboardCheck size={17} /></div>
          <div>
            <p className="text-sm font-medium text-slate-700">Informe de visita / cierre de servicio</p>
            <p className="text-xs text-slate-400">OTs cerradas en un día: firmas, repuestos consumidos y coste — documento imprimible.</p>
          </div>
        </div>
        <ArrowRight size={16} className="text-slate-300" />
      </Link>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-blue-600"><Wrench size={19} /></div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">OTs totales</p>
              <p className="text-2xl font-bold text-slate-800">{totals.ots}</p>
              <p className="text-xs text-slate-500">{totals.completadas} completadas</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><DollarSign size={19} /></div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Coste acumulado</p>
              <p className="text-2xl font-bold text-slate-800">{fmtMoney(totals.coste)}</p>
              <p className="text-xs text-slate-500">{totals.horas.toFixed(1)} h de trabajo</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-600"><CheckCircle2 size={19} /></div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Cumplimiento PM</p>
              <p className="text-2xl font-bold text-slate-800">{cumplimientoPm.pct}%</p>
              <p className="text-xs text-slate-500">al día + próximos 7 días</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-rose-50 text-rose-600"><Clock size={19} /></div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Planes PM</p>
              <p className="text-2xl font-bold text-slate-800">{cumplimientoPm.alDia + cumplimientoPm.proximo + cumplimientoPm.vencido}</p>
              <p className="text-xs text-slate-500">{cumplimientoPm.vencido} vencidos</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Órdenes completadas por mes">
          <BarChart points={byMonth} value="completadas" label="OTs cerradas en los últimos 6 meses." />
        </Card>
        <Card title="Coste por mes (RD$)">
          <BarChart points={byMonth} value="coste" label="Suma del coste de las OTs cerradas, por mes." />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Actividad por servicio">
          <HorizontalBars rows={byService} />
        </Card>
        <Card title="Cumplimiento del plan de mantenimiento">
          <div className="space-y-4">
            <div className="space-y-2">
              <Row name="Planes al día" count={cumplimientoPm.alDia} color="bg-emerald-500" pct={(cumplimientoPm.alDia / Math.max(1, cumplimientoPm.alDia + cumplimientoPm.proximo + cumplimientoPm.vencido)) * 100} />
              <Row name="Próximos (7 días)" count={cumplimientoPm.proximo} color="bg-amber-500" pct={(cumplimientoPm.proximo / Math.max(1, cumplimientoPm.alDia + cumplimientoPm.proximo + cumplimientoPm.vencido)) * 100} />
              <Row name="Vencidos" count={cumplimientoPm.vencido} color="bg-rose-500" pct={(cumplimientoPm.vencido / Math.max(1, cumplimientoPm.alDia + cumplimientoPm.proximo + cumplimientoPm.vencido)) * 100} />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              Indicador equivalente para auditoría ISO 9001 / plan anual RD 1616/2009.
              {cumplimientoPm.pct >= 90 && <Badge status="operativo">Excelente</Badge>}
              {cumplimientoPm.pct >= 75 && cumplimientoPm.pct < 90 && <Badge status="proximo">Aceptable</Badge>}
              {cumplimientoPm.pct < 75 && <Badge status="vencido">Revisar plan</Badge>}
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-6">
        <CostPerEquipmentCard />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <AnualRd1616Card />
        <FiabilidadCard />
      </div>
    </div>
  );
}

/** Informe TCO: coste real por equipo (OTs + horas + repuestos consumidos). */
function CostPerEquipmentCard() {
  const { data: rows } = useQuery({
    queryKey: ["reports-cost"],
    queryFn: () => apiGet<CostPerEquipment[]>("/api/reports/cost-per-equipment"),
  });

  return (
    <Card
      title="Coste real por equipo (TCO)"
      actions={<Boxes size={15} className="text-slate-300" />}
    >
      <p className="mb-3 text-xs text-slate-500">
        Coste total de propiedad: mano de obra imputada en OTs (coste + horas) más repuestos consumidos. Útil para justificar renovación
        de equipos (análisis técnico-económico).
      </p>
      {!rows || rows.length === 0 ? (
        <EmptyState message="Sin costes registrados todavía: cierra OTs con coste/horas o consume repuestos." />
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Equipo</th>
                <th className="px-3 py-2 text-right">OTs</th>
                <th className="px-3 py-2 text-right">Horas</th>
                <th className="px-3 py-2 text-right">Coste OTs</th>
                <th className="px-3 py-2 text-right">Repuestos</th>
                <th className="px-3 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.equipmentId} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <span className="font-medium text-slate-700">{r.name}</span>
                    {r.inventoryNo && <span className="ml-2 font-mono text-[11px] text-slate-400">{r.inventoryNo}</span>}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-500">{r.ots}</td>
                  <td className="px-3 py-2 text-right text-slate-500">{r.horas}</td>
                  <td className="px-3 py-2 text-right text-slate-600">{fmtMoney(r.costeOts)}</td>
                  <td className="px-3 py-2 text-right text-slate-600">{fmtMoney(r.costeRepuestos)}</td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-800">{fmtMoney(r.costeTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Informe anual RD 1616/2009: cobertura de verificaciones de seguridad por servicio. */
function AnualRd1616Card() {
  const { data: anual } = useQuery({
    queryKey: ["reports-anual"],
    queryFn: () => apiGet<AnualRd1616>("/api/reports/anual-rd1616"),
  });

  if (!anual) {
    return (
      <Card title="Informe anual RD 1616/2009" actions={<FileCheck2 size={15} className="text-slate-300" />}>
        <EmptyState message="Calculando cobertura del año en curso…" />
      </Card>
    );
  }

  return (
    <Card title={`Informe anual de verificaciones — ${anual.year}`} actions={<FileCheck2 size={15} className="text-slate-300" />}>
      <p className="mb-3 text-xs text-slate-500">
        Equipos electromédicos verificados en el año en curso por servicio (RD 1616/2009, art. 12 · verificación periódica). Útil para
        justificar el cumplimiento del plan anual ante el órgano competente.
      </p>
      <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2">Servicio</th>
            <th className="px-3 py-2 text-right">Total</th>
            <th className="px-3 py-2 text-right">Verificados</th>
            <th className="px-3 py-2 text-right">Pendientes</th>
            <th className="px-3 py-2 text-right">% cobertura</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {anual.porServicio.map((r) => (
            <tr key={r.department} className="hover:bg-slate-50">
              <td className="px-3 py-2 font-medium text-slate-700">{r.department}</td>
              <td className="px-3 py-2 text-right text-slate-600">{r.total}</td>
              <td className="px-3 py-2 text-right text-slate-600">{r.verificados}</td>
              <td className="px-3 py-2 text-right text-slate-600">{r.pendientes}</td>
              <td className="px-3 py-2 text-right">
                <Badge status={r.pct >= 90 ? "operativo" : r.pct >= 60 ? "proximo" : "averiado"}>{r.pct.toLocaleString("es-ES")}%</Badge>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200">
          <tr className="bg-slate-50 font-semibold text-slate-800">
            <td className="px-3 py-2">Total</td>
            <td className="px-3 py-2 text-right">{anual.totales.total}</td>
            <td className="px-3 py-2 text-right">{anual.totales.verificados}</td>
            <td className="px-3 py-2 text-right">{anual.totales.pendientes}</td>
            <td className="px-3 py-2 text-right">{anual.totales.pct.toLocaleString("es-ES")}%</td>
          </tr>
        </tfoot>
      </table>
      </div>
    </Card>
  );
}

/** Fiabilidad por clase de riesgo: MTBF/MTTR y tasa de averías por equipo. */
function FiabilidadCard() {
  const { data: rows } = useQuery({
    queryKey: ["reports-fiabilidad"],
    queryFn: () => apiGet<FiabilidadRow[]>("/api/reports/fiabilidad"),
  });
  const labels: Record<string, string> = { alto: "Riesgo alto", medio: "Riesgo medio", bajo: "Riesgo bajo" };

  return (
    <Card title="Fiabilidad por clase de riesgo" actions={<Gauge size={15} className="text-slate-300" />}>
      <p className="mb-3 text-xs text-slate-500">
        MTBF (días entre averías) y MTTR (horas por avería) por clase de riesgo. Justifica renovación de equipos y el ajuste del plan
        preventivo.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Clase</th>
              <th className="px-3 py-2 text-right">Equipos</th>
              <th className="px-3 py-2 text-right">Averías</th>
              <th className="px-3 py-2 text-right">Horas</th>
              <th className="px-3 py-2 text-right">MTBF</th>
              <th className="px-3 py-2 text-right">MTTR</th>
              <th className="px-3 py-2 text-right">Tasa</th>
              <th className="px-3 py-2 text-right">Repuestos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows?.map((r) => (
              <tr key={r.riskClass} className="hover:bg-slate-50">
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                    <ShieldAlert size={13} className={r.riskClass === "alto" ? "text-rose-500" : r.riskClass === "medio" ? "text-amber-500" : "text-emerald-500"} />
                    {labels[r.riskClass] ?? r.riskClass}
                  </span>
                  {r.riskClass === "alto" && r.tasaAverias > 1 && <Badge status="averiado">Revisar</Badge>}
                </td>
                <td className="px-3 py-2 text-right text-slate-600">{r.equipos}</td>
                <td className="px-3 py-2 text-right text-slate-600">{r.averias}</td>
                <td className="px-3 py-2 text-right text-slate-600">{r.horasMantenimiento}</td>
                <td className="px-3 py-2 text-right text-slate-600">{r.mtbfDias != null ? `${r.mtbfDias} d` : "—"}</td>
                <td className="px-3 py-2 text-right text-slate-600">{r.mttrHoras != null ? `${r.mttrHoras} h` : "—"}</td>
                <td className="px-3 py-2 text-right text-slate-600">{r.tasaAverias} /eq·año</td>
                <td className="px-3 py-2 text-right text-slate-600">{fmtMoney(r.costeRepuestos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Row({ name, count, color, pct }: { name: string; count: number; color: string; pct: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="font-medium text-slate-600">{name}</span>
        <span className="text-slate-400">{count}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}