import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ClipboardCheck, Printer, Wrench } from "lucide-react";
import type { VisitaReport } from "@biomed/shared";
import { apiGet } from "../api";
import { Button, Field, fmtDate, fmtMoney, inputCls } from "../components/ui";
import { Link } from "react-router-dom";

/** Informe imprimible de visita / cierre de servicio (grupo de OTs cerradas en un día). */
export default function InformeVisita() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const fecha = params.get("fecha") ?? "";
  const tecnico = params.get("tecnico") ?? "";

  const { data: report, isLoading, isError } = useQuery({
    queryKey: ["visita", fecha, tecnico],
    queryFn: () => apiGet<VisitaReport>(`/api/reports/visita?fecha=${fecha}${tecnico ? `&tecnico=${encodeURIComponent(tecnico)}` : ""}`),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(fecha),
  });

  // Sin fecha: formulario para seleccionar el día (y opcionalmente el técnico)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return <VisitaPicker onPick={(f, t) => navigate(`/informe-visita?fecha=${f}${t ? `&tecnico=${encodeURIComponent(t)}` : ""}`)} />;
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to="/informes" className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft size={15} /> Volver a informes
        </Link>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => navigate("/informe-visita")}>
            <ClipboardCheck size={15} /> Elegir otro día
          </Button>
          <Button onClick={() => window.print()}><Printer size={15} /> Imprimir / PDF</Button>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-400">Generando informe de visita…</p>
      ) : isError || !report ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          No hay un informe para la fecha seleccionada (¿la fecha es correcta y hay OTs cerradas ese día?).
        </div>
      ) : (
        <div id="print-area" className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:shadow-none print:p-0">
          <header className="mb-8 flex items-start justify-between border-b-2 border-slate-800 pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                {report.centro.hospitalName || "Servicio de Electromedicina"}
              </p>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">Informe de visita · cierre de servicio</h1>
              <p className="text-sm text-slate-500">Documento de auditoría de mantenimiento</p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <p>{report.centro.hospitalSubtitle}</p>
              <p>{report.centro.regNumber && `Registro: ${report.centro.regNumber}`}</p>
              <p className="mt-1 font-semibold text-slate-700">Fecha: {fmtDate(report.fecha)}</p>
              {report.tecnico && <p>Técnico: {report.tecnico}</p>}
            </div>
          </header>

          {/* Resumen */}
          <section className="mb-8 grid grid-cols-4 gap-3">
            <Sum k="OTs cerradas" v={String(report.totales.ots)} />
            <Sum k="Horas imputadas" v={`${report.totales.horas}`} />
            <Sum k="Coste OTs" v={fmtMoney(report.totales.costeOts)} />
            <Sum k="Coste total" v={fmtMoney(report.totales.costeTotal)} />
          </section>

          {/* OTs */}
          <section className="mb-8">
            <h2 className="mb-2 border-b border-slate-200 pb-1 text-sm font-semibold uppercase tracking-wide text-slate-600">
              Órdenes de trabajo ({report.ots.length})
            </h2>
            {report.ots.length === 0 ? (
              <p className="text-sm text-slate-400">Sin OTs cerradas en la fecha seleccionada.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5 text-left">OT</th>
                    <th className="px-2 py-1.5 text-left">Equipo</th>
                    <th className="px-2 py-1.5 text-left">Servicio</th>
                    <th className="px-2 py-1.5 text-left">Tipo</th>
                    <th className="px-2 py-1.5 text-left">Actuación realizada</th>
                    <th className="px-2 py-1.5 text-right">Horas</th>
                    <th className="px-2 py-1.5 text-right">Coste</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {report.ots.map((w) => (
                    <tr key={w.id}>
                      <td className="px-2 py-1.5 font-mono text-slate-500">#{w.id}</td>
                      <td className="px-2 py-1.5 font-medium text-slate-700">
                        {w.equipmentName}
                        {w.inventoryNo && <span className="ml-1 font-mono text-[10px] text-slate-400">{w.inventoryNo}</span>}
                      </td>
                      <td className="px-2 py-1.5 text-slate-600">{w.department}</td>
                      <td className="px-2 py-1.5 capitalize text-slate-600">{w.type}</td>
                      <td className="px-2 py-1.5 text-slate-600">{w.resolution ?? w.description ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right text-slate-600">{w.hours ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right text-slate-600">{w.cost != null ? fmtMoney(w.cost) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Repuestos */}
          <section className="mb-8">
            <h2 className="mb-2 border-b border-slate-200 pb-1 text-sm font-semibold uppercase tracking-wide text-slate-600">
              Repuestos consumidos ({report.repuestos.length})
            </h2>
            {report.repuestos.length === 0 ? (
              <p className="text-sm text-slate-400">Sin consumos de repuestos en estas OTs.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5 text-left">Repuesto</th>
                    <th className="px-2 py-1.5 text-right">Cantidad</th>
                    <th className="px-2 py-1.5 text-right">P. unitario</th>
                    <th className="px-2 py-1.5 text-right">Importe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {report.repuestos.map((r) => (
                    <tr key={r.partName}>
                      <td className="px-2 py-1.5 font-medium text-slate-700">{r.partName}</td>
                      <td className="px-2 py-1.5 text-right text-slate-600">{r.qty}</td>
                      <td className="px-2 py-1.5 text-right text-slate-600">{r.unitCost != null ? fmtMoney(r.unitCost) : "—"}</td>
                      <td className="px-2 py-1.5 text-right text-slate-600">{fmtMoney(r.importe)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold text-slate-800">
                    <td className="px-2 py-1.5">Total repuestos</td>
                    <td className="px-2 py-1.5" />
                    <td className="px-2 py-1.5" />
                    <td className="px-2 py-1.5 text-right">{fmtMoney(report.totales.costeRepuestos)}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </section>

          {/* Firmas */}
          <footer className="mt-12 grid grid-cols-2 gap-16">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Técnico responsable</p>
              <div className="border-b border-slate-400 pt-10" />
              <p className="pt-1 text-xs text-slate-500">{report.tecnico ?? "—"}</p>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Responsable del centro</p>
              <div className="border-b border-slate-400 pt-10" />
              <p className="pt-1 text-xs text-slate-500">{report.centro.techManager ?? "—"}</p>
            </div>
          </footer>
        </div>
      )}
    </div>
  );
}

function Sum({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{k}</p>
      <p className="text-lg font-bold text-slate-800">{v}</p>
    </div>
  );
}

function VisitaPicker({ onPick }: { onPick: (fecha: string, tecnico: string) => void }) {
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [tecnico, setTecnico] = useState("");
  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-4 flex items-center gap-2 text-sm text-slate-600">
        <Wrench size={16} /> El informe agrupa las OTs cerradas en un mismo día (ideal tras un cierre en lote).
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPick(fecha, tecnico.trim());
        }}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <Field label="Fecha de la visita" required>
          <input type="date" className={inputCls} value={fecha} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setFecha(e.target.value)} />
        </Field>
        <Field label="Técnico (opcional)">
          <input className={inputCls} value={tecnico} onChange={(e) => setTecnico(e.target.value)} placeholder="Quien firmó el cierre…" />
        </Field>
        <div className="flex justify-end">
          <Button type="submit"><ClipboardCheck size={15} /> Generar informe</Button>
        </div>
      </form>
    </div>
  );
}