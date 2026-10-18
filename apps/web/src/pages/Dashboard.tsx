import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Clock,
  DollarSign,
  ListTodo,
  Package,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wrench,
} from "lucide-react";
import type { Alerts, Dashboard, Reports } from "@biomed/shared";
import { apiGet } from "../api";
import { Card, PageHeader, fmtMoney, fmtDate } from "../components/ui";

function Donut({ value, total, label, color }: { value: number; total: number; label: string; color: string }) {
  const pct = total <= 0 ? 0 : Math.min(100, Math.round((value / total) * 100));
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;

  return (
    <div className="flex items-center gap-3">
      <svg width="76" height="76" viewBox="0 0 76 76" className="shrink-0">
        <circle cx="38" cy="38" r={r} strokeWidth="8" className="text-slate-100 dark:text-slate-800" fill="none" />
        <circle
          cx="38"
          cy="38"
          r={r}
          strokeWidth="8"
          fill="none"
          strokeLinecap="round"
          className={color}
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform="rotate(-90 38 38)"
        />
        <text x="38" y="42" textAnchor="middle" className="text-sm font-semibold fill-slate-700 dark:fill-slate-200">
          {pct}%
        </text>
      </svg>
      <div>
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {value}/{total}
        </p>
      </div>
    </div>
  );
}

function Sparkline({ points }: { points: Array<{ label: string; completadas: number }> }) {
  if (points.length === 0) return null;
  const vals = points.map((p) => p.completadas);
  const max = Math.max(1, ...vals);
  const min = Math.min(...vals);
  const range = max - min || 1;
  const w = 160;
  const h = 36;
  const step = w / Math.max(1, points.length - 1);
  const path = points
    .map((p, i) => {
      const v = p.completadas;
      const x = i * step;
      const y = h - ((v - min) / range) * (h - 6) - 3;
      return `${i === 0 ? "M" : "L"} ${x} ${y}`;
    })
    .join(" ");

  const area = `${path} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <path d={area} className="fill-blue-500/10 dark:fill-blue-400/10" />
      <path d={path} fill="none" strokeWidth="1.8" className="stroke-blue-500 dark:stroke-blue-400" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function KpiGlass({
  icon: Icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: typeof Package;
  label: string;
  value: string | number;
  sub?: string;
  accent: string;
}) {
  return (
    <Card className="p-0">
      <div className="flex items-start justify-between p-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500">{label}</p>
          <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{value}</p>
          {sub && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{sub}</p>}
        </div>
        <div className={`grid h-10 w-10 place-items-center rounded-xl ring-1 ring-slate-900/5 backdrop-blur dark:ring-white/5 ${accent}`}>
          <Icon size={18} />
        </div>
      </div>
    </Card>
  );
}

function AlertList({ title, items, to, tone }: { title: string; items: Array<{ id: number; name: string; date: string | null }>; to: string; tone: "rose" | "amber" | "indigo" }) {
  const tones = {
    rose: "text-rose-700 bg-rose-50/80 border-rose-200/70 dark:text-rose-300 dark:bg-rose-500/10 dark:border-rose-400/20",
    amber: "text-amber-700 bg-amber-50/80 border-amber-200/70 dark:text-amber-300 dark:bg-amber-400/10 dark:border-amber-300/20",
    indigo: "text-indigo-700 bg-indigo-50/80 border-indigo-200/70 dark:text-indigo-300 dark:bg-indigo-500/10 dark:border-indigo-400/20",
  } as const;
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <ListTodo size={14} /> {title} ({items.length})
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400 dark:text-slate-500">Nada pendiente.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.slice(0, 4).map((it) => (
            <li key={it.id} className={`flex flex-col rounded-xl border px-2.5 py-1.5 text-xs backdrop-blur ${tones[tone]}`} title={`${it.name} · ${it.date ?? ""}`}>
              <span className="truncate font-medium">{it.name}</span>
              <span className="text-[10px] opacity-70">{fmtDate(it.date)}</span>
            </li>
          ))}
          {items.length > 4 && <li className="text-xs text-slate-400 dark:text-slate-500">+{items.length - 4} más…</li>}
        </ul>
      )}
      <Link to={to} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">
        Ver todo <TrendingUp size={12} />
      </Link>
    </div>
  );
}

export default function Dashboard() {
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/api/dashboard") });
  const { data: alerts } = useQuery({ queryKey: ["alerts"], queryFn: () => apiGet<Alerts>("/api/alerts") });
  const { data: reports } = useQuery({ queryKey: ["reports-lite"], queryFn: () => apiGet<Reports>("/api/reports"), staleTime: 60_000 });

  if (isLoading || !data) {
    // Skeleton con la misma retícula que el panel cargado: la percepción de
    // velocidad mejora frente a un texto en vacío (estilo A: glass + shimmer).
    return (
      <div className="space-y-6" aria-busy="true" aria-live="polite">
        <div className="h-28 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 dark:border-slate-700/60 dark:bg-slate-900/70" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 dark:border-slate-700/60 dark:bg-slate-900/70" style={{ animationDelay: `${i * 80}ms` }} />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="h-56 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 lg:col-span-2 dark:border-slate-700/60 dark:bg-slate-900/70" />
          <div className="h-56 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 dark:border-slate-700/60 dark:bg-slate-900/70" />
        </div>
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando indicadores…</p>
      </div>
    );
  }

  const d = data;
  const pctOp = Math.round((d.equipment.operativo / Math.max(1, d.equipment.total)) * 100);
  const hasAlerts = alerts && (alerts.counts.pmVencidos + alerts.counts.calVencidos + alerts.counts.avisosAbiertos + alerts.counts.pmProximos + alerts.counts.calProximos + alerts.counts.partsBajoMinimo + alerts.counts.garantiasVencidas + alerts.counts.contratosProximos) > 0;
  const spark = reports?.byMonth?.slice(-6) ?? [];

  return (
    <div className="relative space-y-6">
      <div className="pointer-events-none absolute inset-x-0 -top-24 -z-10 h-80 bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.18),transparent_60%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.12),transparent_65%)]" />
      <PageHeader
        gradient
        title="Panel de electromedicina"
        subtitle="Visión unificada: disponibilidad, mantenimiento preventivo, incidencias y coste."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/equipos" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-sm text-slate-700 shadow-sm backdrop-blur transition hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800">
              <Package size={16} /> Inventario
            </Link>
            <Link to="/ordenes" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-sm text-slate-700 shadow-sm backdrop-blur transition hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800">
              <Wrench size={16} /> Órdenes
            </Link>
            <Link to="/avisos" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-sm text-slate-700 shadow-sm backdrop-blur transition hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800">
              <BellRing size={16} /> Avisos
            </Link>
            <Link to="/pm" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-sm text-slate-700 shadow-sm backdrop-blur transition hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800">
              <CalendarDays size={16} /> PM
            </Link>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("biomed:open-qr"))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-sm text-slate-700 shadow-sm backdrop-blur transition hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ScanLine size={16} /> Escanear QR
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiGlass icon={Package} label="Equipos" value={d.equipment.total} sub={`${pctOp}% operativos`} accent="bg-gradient-to-br from-blue-500/15 to-blue-600/5 text-blue-600 dark:text-blue-400" />
        <KpiGlass icon={Wrench} label="OTs abiertas" value={d.workOrders.abiertas} sub={`${d.workOrders.completadasMes} cerradas este mes`} accent="bg-gradient-to-br from-violet-500/15 to-violet-600/5 text-violet-600 dark:text-violet-400" />
        <KpiGlass icon={ShieldCheck} label="Cumplimiento PM" value={`${d.pm.cumplimiento}%`} sub={`${d.pm.vencido} vencidos`} accent="bg-gradient-to-br from-emerald-500/15 to-emerald-600/5 text-emerald-600 dark:text-emerald-400" />
        <KpiGlass icon={BellRing} label="Avisos abiertos" value={d.requests.abiertos} sub="Pendientes de atender" accent="bg-gradient-to-br from-rose-500/15 to-rose-600/5 text-rose-600 dark:text-rose-400" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Evolución de OTs cerradas</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Últimos 6 meses</p>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <TrendingUp size={12} /> Tendencia mensual
            </div>
          </div>
          <Sparkline points={spark} />
          <div className="mt-3 grid grid-cols-3 gap-3 text-center text-xs">
            <div className="rounded-xl border border-slate-200/70 bg-white/70 p-2 dark:border-slate-700/60 dark:bg-slate-900/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">MTTR</p>
              <p className="mt-0.5 text-sm font-medium text-slate-700 dark:text-slate-200">{d.workOrders.mttrHoras} h</p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-white/70 p-2 dark:border-slate-700/60 dark:bg-slate-900/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">MTBF</p>
              <p className="mt-0.5 text-sm font-medium text-slate-700 dark:text-slate-200">{d.workOrders.mtbfDias} d</p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-white/70 p-2 dark:border-slate-700/60 dark:bg-slate-900/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">Coste medio OT</p>
              <p className="mt-0.5 text-sm font-medium text-slate-700 dark:text-slate-200">{fmtMoney(d.workOrders.costeMedio)}</p>
            </div>
          </div>
        </Card>
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Estado del parque</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Disponibilidad global</p>
            </div>
            <Sparkles size={14} className="text-slate-400 dark:text-slate-500" />
          </div>
          <div className="space-y-3">
            <Donut value={d.equipment.operativo} total={d.equipment.total} label="Operativos" color="stroke-emerald-400 dark:stroke-emerald-300" />
            <Donut value={d.equipment.enMantenimiento} total={d.equipment.total} label="En mantenimiento" color="stroke-amber-400 dark:stroke-amber-300" />
            <Donut value={d.equipment.averiado} total={d.equipment.total} label="Averiados" color="stroke-rose-400 dark:stroke-rose-300" />
          </div>
        </Card>
      </div>

      {hasAlerts && (
        <Card title="Panel de hoy — prioridades">
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            <AlertList title="PM vencidos" items={alerts!.pmVencidos} to="/pm" tone="rose" />
            <AlertList title="Calibraciones" items={[...alerts!.calVencidos, ...alerts!.calProximos].slice(0, 6)} to="/calibracion" tone="amber" />
            <AlertList title="Avisos abiertos" items={alerts!.avisosAbiertos} to="/avisos" tone="indigo" />
            <AlertList title="OTs abiertas" items={alerts!.otAbiertas} to="/ordenes" tone="indigo" />
            <AlertList title="Repuestos bajo mínimo" items={alerts!.partsBajoMinimo} to="/repuestos" tone="rose" />
            <AlertList title="Garantías / Contratos" items={[...alerts!.garantiasVencidas, ...alerts!.contratosProximos].slice(0, 6)} to="/equipos" tone="amber" />
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Equipos por servicio">
          {Object.entries(d.equipment.porServicio).length === 0 ? (
            <p className="text-sm text-slate-400 dark:text-slate-500">Sin datos</p>
          ) : (
            <div className="space-y-2">
              {Object.entries(d.equipment.porServicio)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8)
                .map(([svc, count]) => {
                  const w = Math.round((count / Math.max(1, d.equipment.total)) * 100);
                  return (
                    <div key={svc}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium text-slate-600 dark:text-slate-300">{svc}</span>
                        <span className="text-slate-400 dark:text-slate-500">{count}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500" style={{ width: `${w}%` }} />
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </Card>
        <Card title="Atención rápida">
          <div className="grid gap-2">
            {d.pm.vencido > 0 && (
              <Link to="/pm" className="group flex items-center justify-between rounded-xl border border-rose-200/70 bg-rose-50/80 px-3 py-2.5 text-sm text-rose-800 backdrop-blur transition hover:bg-rose-100/80 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/15">
                <span className="flex items-center gap-2"><AlertTriangle size={16} /> {d.pm.vencido} plan(es) de PM vencidos</span>
                <TrendingUp size={14} className="opacity-60 transition group-hover:translate-x-0.5" />
              </Link>
            )}
            {d.requests.abiertos > 0 && (
              <Link to="/avisos" className="group flex items-center justify-between rounded-xl border border-indigo-200/70 bg-indigo-50/80 px-3 py-2.5 text-sm text-indigo-800 backdrop-blur transition hover:bg-indigo-100/80 dark:border-indigo-400/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/15">
                <span className="flex items-center gap-2"><BellRing size={16} /> {d.requests.abiertos} aviso(s) abiertos</span>
                <TrendingUp size={14} className="opacity-60 transition group-hover:translate-x-0.5" />
              </Link>
            )}
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Link to="/equipos" className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white/70 px-3 py-2 text-sm text-slate-700 transition hover:bg-white dark:border-slate-700/60 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-800">
                <Package size={16} /> Inventario
              </Link>
              <Link to="/ordenes/nueva" className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white/70 px-3 py-2 text-sm text-slate-700 transition hover:bg-white dark:border-slate-700/60 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-800">
                <Wrench size={16} /> Nueva OT
              </Link>
            </div>
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-white/70 px-4 py-2.5 text-xs text-slate-500 shadow-sm backdrop-blur-xl dark:border-slate-700/60 dark:bg-slate-900/70 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-500 dark:text-emerald-400" /> Datos en tiempo real · Centro activo</span>
        <span>UNE-EN 62353 · RD 1616/2009</span>
      </div>
    </div>
  );
}
