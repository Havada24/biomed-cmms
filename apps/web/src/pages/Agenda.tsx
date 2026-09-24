import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CalendarClock, CalendarRange, ChevronLeft, ChevronRight, Wrench } from "lucide-react";
import type { Paged, WorkOrder } from "@biomed/shared";
import { apiGet, apiPatch } from "../api";
import { Badge, Button, EmptyState, fmtDate, humanize, PageHeader } from "../components/ui";

type PmRow = {
  id: number;
  equipmentId: number;
  equipmentName: string;
  title: string;
  intervalDays: number;
  lastRun: string | null;
  nextDue: string;
  inventoryNo: string | null;
  department: string | null;
};

const DAY_MS = 24 * 3600 * 1000;
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const OPEN_STATUS = ["pendiente", "asignada", "en_curso", "en_espera_pieza"];

function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // 0 = lunes
  return new Date(x.getTime() - dow * DAY_MS);
}
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function isToday(d: Date): boolean {
  return ymd(d) === ymd(new Date());
}

export default function Agenda() {
  const qc = useQueryClient();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));

  const { data: woPage } = useQuery({
    queryKey: ["work-orders", "agenda"],
    queryFn: () => apiGet<Paged<WorkOrder>>("/api/work-orders?page=1&pageSize=500"),
  });
  const { data: pms } = useQuery({ queryKey: ["pm"], queryFn: () => apiGet<PmRow[]>("/api/pm") });

  const plan = useMutation({
    mutationFn: ({ id, plannedDate }: { id: number; plannedDate: string | null }) =>
      apiPatch(`/api/work-orders/${id}`, { plannedDate }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["work-orders"] });
    },
  });

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const openWos = (woPage?.items ?? []).filter((w) => OPEN_STATUS.includes(w.status));
  const byDay = (d: Date) => {
    const key = ymd(d);
    return openWos.filter((w) => w.plannedDate !== null && w.plannedDate.slice(0, 10) === key);
  };
  const pmByDay = (d: Date) => {
    const key = ymd(d);
    return (pms ?? []).filter((p) => p.nextDue.slice(0, 10) === key);
  };
  const unplanned = openWos.filter((w) => !w.plannedDate);

  return (
    <div>
      <PageHeader
        title="Agenda del técnico"
        subtitle="Planificación semanal: OTs con fecha prevista y mantenimientos preventivos que tocan esta semana."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setWeekStart(startOfWeek(new Date()))}>
              Hoy
            </Button>
            <Button variant="ghost" onClick={() => setWeekStart(addDays(weekStart, -7))}>
              <ChevronLeft size={16} />
            </Button>
            <Button variant="ghost" onClick={() => setWeekStart(addDays(weekStart, 7))}>
              <ChevronRight size={16} />
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-700">
          Semana del {fmtDate(ymd(days[0]))} al {fmtDate(ymd(days[6]))}
        </p>
        <p className="flex items-center gap-1.5 text-xs text-slate-400">
          <CalendarRange size={14} /> {openWos.length} OT abiertas · {unplanned.length} sin planificar
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        <div className="overflow-x-auto">
          <div className="grid min-w-[940px] grid-cols-7 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
            {days.map((d) => (
              <div key={ymd(d)} className={`min-h-[380px] ${isToday(d) ? "bg-emerald-50/50" : "bg-white"}`}>
                <div className={`border-b px-3 py-2 ${isToday(d) ? "border-emerald-200" : "border-slate-100"}`}>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {WEEKDAYS[(d.getDay() + 6) % 7]}
                  </p>
                  <p className={`text-sm font-bold ${isToday(d) ? "text-emerald-700" : "text-slate-700"}`}>
                    {d.getDate()}/{d.getMonth() + 1}
                    {isToday(d) && <span className="ml-1.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">HOY</span>}
                  </p>
                </div>
                <div className="space-y-1.5 p-2">
                  {pmByDay(d).map((p) => (
                    <Link
                      key={`pm-${p.id}`}
                      to="/pm"
                      className="block rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 transition hover:border-emerald-300"
                      title={`PM ${p.title} · ${p.inventoryNo ?? ""} ${p.department ?? ""}`}
                    >
                      <p className="flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                        <Wrench size={11} /> PM: {p.equipmentName}
                      </p>
                      <p className="mb-1 truncate text-[10px] text-emerald-600">{p.title}</p>
                      <Badge status="proximo">PM</Badge>
                    </Link>
                  ))}
                  {byDay(d).map((w) => (
                    <Link
                      key={`wo-${w.id}`}
                      to={`/ordenes/${w.id}/imprimir`}
                      className="block rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-2 transition hover:border-blue-300"
                      title="Abrir el documento imprimible de la OT"
                    >
                      <p className="flex items-center gap-1 text-[11px] font-semibold text-slate-800">
                        OT #{w.id} · {w.equipmentName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Badge status={w.status}>{humanize(w.status)}</Badge>
                        <Badge status={w.type}>{w.type}</Badge>
                        {w.priority === "alta" && <Badge status="averiado">prioridad alta</Badge>}
                      </div>
                    </Link>
                  ))}
                  {byDay(d).length === 0 && pmByDay(d).length === 0 && (
                    <p className="px-1 pt-2 text-[11px] text-slate-300">—</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Pendientes sin planificar */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
            <CalendarClock size={15} /> Sin planificar ({unplanned.length})
          </p>
          {unplanned.length === 0 ? (
            <EmptyState message="Todas las OTs abiertas tienen fecha prevista." />
          ) : (
            <ul className="max-h-[420px] space-y-2 overflow-auto">
              {unplanned.map((w) => (
                <li key={w.id} className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-700">
                        <Link to={`/ordenes/${w.id}/imprimir`} className="hover:underline">OT #{w.id}</Link> · {w.equipmentName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1">
                        <Badge status={w.type}>{w.type}</Badge>
                        {w.priority === "alta" && <Badge status="averiado">alta</Badge>}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="date"
                      className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      value=""
                      onChange={(e) => plan.mutate({ id: w.id, plannedDate: e.target.value || null })}
                      title="Elegir fecha y asignarla a esta OT"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}