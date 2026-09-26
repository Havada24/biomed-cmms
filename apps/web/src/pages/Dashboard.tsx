import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Activity, AlertTriangle, BellRing, Clock, DollarSign, ListTodo, Package, ShieldCheck, Wrench } from "lucide-react";
import type { Alerts, Dashboard } from "@biomed/shared";
import { apiGet } from "../api";
import { Card, fmtMoney, fmtDate, humanize } from "../components/ui";

function Stat({ icon: Icon, label, value, sub, tint }: { icon: typeof Package; label: string; value: string | number; sub?: string; tint: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <div className={`grid h-10 w-10 place-items-center rounded-xl ${tint}`}>
          <Icon size={19} />
        </div>
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
          <p className="text-2xl font-bold text-slate-800">{value}</p>
          {sub && <p className="text-xs text-slate-500">{sub}</p>}
        </div>
      </div>
    </div>
  );
}

function AlertList({ title, items, to, tone }: { title: string; items: Array<{ id: number; name: string; date: string | null }>; to: string; tone: "rose" | "amber" | "indigo" }) {
  const tones = {
    rose: "text-rose-700 bg-rose-50 border-rose-200",
    amber: "text-amber-700 bg-amber-50 border-amber-200",
    indigo: "text-indigo-700 bg-indigo-50 border-indigo-200",
  };
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <ListTodo size={14} /> {title} ({items.length})
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">Nada pendiente.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.slice(0, 5).map((it) => (
            <li key={it.id} className={`truncate rounded-lg border px-2.5 py-1.5 text-xs ${tones[tone]}`} title={`${it.name} · ${it.date ?? ""}`}>
              <span className="block truncate">{it.name}</span>
              <span className="opacity-70">{fmtDate(it.date)}</span>
            </li>
          ))}
          {items.length > 5 && <li className="text-xs text-slate-400">+{items.length - 5} más…</li>}
        </ul>
      )}
      <Link to={to} className="mt-2 inline-block text-xs font-medium text-blue-600 hover:underline">Ver todo →</Link>
    </div>
  );
}

export default function Dashboard() {
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/api/dashboard") });
  const { data: alerts } = useQuery({ queryKey: ["alerts"], queryFn: () => apiGet<Alerts>("/api/alerts") });

  if (isLoading || !data) {
    return <div className="text-sm text-slate-400">Cargando indicadores…</div>;
  }

  const d = data;
  const pct = Math.round((d.equipment.operativo / Math.max(1, d.equipment.total)) * 100);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Panel de electromedicina</h1>
        <p className="mt-1 text-sm text-slate-500">Visión global de equipos, mantenimiento y KPIs del servicio.</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={Package} label="Equipos" value={d.equipment.total} sub={`${pct}% operativos`} tint="bg-blue-50 text-blue-600" />
        <Stat icon={Wrench} label="OTs abiertas" value={d.workOrders.abiertas} sub={`${d.workOrders.completadasMes} cerradas este mes`} tint="bg-indigo-50 text-indigo-600" />
        <Stat icon={ShieldCheck} label="Cumplimiento PM" value={`${d.pm.cumplimiento}%`} sub={`${d.pm.vencido} vencidos`} tint="bg-emerald-50 text-emerald-600" />
        <Stat icon={BellRing} label="Avisos abiertos" value={d.requests.abiertos} sub="pendientes de atender" tint="bg-rose-50 text-rose-600" />
      </div>

      {/* Panel de hoy: cola de trabajo priorizada */}
      {alerts && (alerts.counts.pmVencidos + alerts.counts.calVencidos + alerts.counts.avisosAbiertos + alerts.counts.pmProximos + alerts.counts.calProximos + alerts.counts.partsBajoMinimo + alerts.counts.garantiasVencidas + alerts.counts.contratosProximos) > 0 && (
        <Card title="📌 Panel de hoy — pendientes">
          <div className="grid gap-6 lg:grid-cols-3">
            <AlertList title="PM vencidos" items={alerts.pmVencidos} to="/pm" tone="rose" />
            <AlertList title="Calibraciones (ve/7/30 días)" items={[...alerts.calVencidos, ...alerts.calProximos]} to="/calibracion" tone="amber" />
            <AlertList title="Avisos abiertos" items={alerts.avisosAbiertos} to="/avisos" tone="indigo" />
          </div>
          <div className="mt-4 grid gap-6 lg:grid-cols-3">
            <AlertList title="OTs abiertas" items={alerts.otAbiertas} to="/ordenes" tone="indigo" />
            <AlertList title="Repuestos bajo mínimo" items={alerts.partsBajoMinimo} to="/repuestos" tone="rose" />
            <AlertList title="Garantías vencidas / contratos a vencer" items={[...alerts.garantiasVencidas, ...alerts.contratosProximos]} to="/equipos" tone="amber" />
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="KPIs de mantenimiento">
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-xl bg-slate-50 p-4 text-center">
              <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-orange-100"><Clock size={18} className="text-orange-600" /></div>
              <p className="text-2xl font-bold text-slate-800">{d.workOrders.mttrHoras} h</p>
              <p className="text-xs text-slate-500">MTTR (tiempo medio de reparación)</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-4 text-center">
              <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-blue-100"><Activity size={18} className="text-blue-600" /></div>
              <p className="text-2xl font-bold text-slate-800">{d.workOrders.mtbfDias} d</p>
              <p className="text-xs text-slate-500">MTBF (tiempo medio entre fallos)</p>
            </div>
          </div>
        </Card>

        <Card title="Equipos por servicio">
          {Object.entries(d.equipment.porServicio).length === 0 ? (
            <p className="text-sm text-slate-400">Sin datos</p>
          ) : (
            <div className="space-y-2">
              {Object.entries(d.equipment.porServicio)
                .sort((a, b) => b[1] - a[1])
                .map(([svc, count]) => (
                  <div key={svc}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-slate-600">{svc}</span>
                      <span className="text-slate-400">{count}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${(count / d.equipment.total) * 100}%` }} />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Estado del parque">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
              <span className="flex items-center gap-2 font-medium text-emerald-800"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Operativos</span>
              <b>{d.equipment.operativo}</b>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
              <span className="flex items-center gap-2 font-medium text-rose-800"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Averiados</span>
              <b>{d.equipment.averiado}</b>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <span className="flex items-center gap-2 font-medium text-amber-800"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> En mantenimiento</span>
              <b>{d.equipment.enMantenimiento}</b>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-slate-600">
              <span className="flex items-center gap-2"><DollarSign size={14} /> Coste medio OT</span>
              <b>{fmtMoney(d.workOrders.costeMedio)}</b>
            </div>
          </div>
        </Card>

        <Card title="Atención rápida">
          <div className="grid gap-2">
            {d.pm.vencido > 0 && (
              <Link to="/pm" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800 hover:bg-rose-100">
                <AlertTriangle size={16} /> {d.pm.vencido} plan(es) de PM vencidos — revisar
              </Link>
            )}
            {d.requests.abiertos > 0 && (
              <Link to="/avisos" className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm text-indigo-800 hover:bg-indigo-100">
                <BellRing size={16} /> {d.requests.abiertos} aviso(s) de avería abiertos
              </Link>
            )}
            <Link to="/equipos" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-100">
              <Package size={16} /> Gestionar inventario ({d.equipment.total} equipos)
            </Link>
          </div>
        </Card>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500 shadow-sm">
        <b className="text-slate-700">Nomenclatura:</b> {humanize("")}Estándares usados en este panel: UNE-EN 62353 (verificación), RD 1616/2009 (clasificación de riesgo).
      </div>
    </div>
  );
}