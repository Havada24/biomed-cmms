import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CalendarClock, ChevronLeft, ChevronRight, ClipboardList, Play } from "lucide-react";
import type { PmSchedule } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, EmptyState, ErrorBlock, fmtDate, LoadingBlock, PageHeader } from "../components/ui";

type PmWithExtras = PmSchedule & { inventoryNo: string | null; department: string; state: "al_dia" | "proximo" | "vencido" };

const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DOW_ES = ["L", "M", "X", "J", "V", "S", "D"];

const fmtDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const chipCls: Record<string, string> = {
  al_dia: "border-blue-200 bg-blue-50 text-blue-700",
  proximo: "border-amber-200 bg-amber-50 text-amber-700",
  vencido: "border-rose-200 bg-rose-50 text-rose-700",
};

export default function CalendarioPM() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canEdit = hasRole("admin", "tecnico");
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const { data: pms, isLoading, isError, refetch } = useQuery({ queryKey: ["pm"], queryFn: () => apiGet<PmWithExtras[]>("/api/pm") });

  const run = useMutation({
    mutationFn: (id: number) => apiPost(`/api/pm/${id}/run`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pm"] });
      qc.invalidateQueries({ queryKey: ["work-orders"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const y = cursor.getFullYear();
  const m = cursor.getMonth();
  const firstDow = (new Date(y, m, 1).getDay() + 6) % 7; // lunes = 0
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(y, m, i + 1)),
  ];

  const todayISO = fmtDay(new Date());

  const byDay = useMemo(() => {
    const map = new Map<string, PmWithExtras[]>();
    const prefix = `${y}-${String(m + 1).padStart(2, "0")}`;
    for (const p of pms ?? []) {
      const due = p.nextDue.slice(0, 10);
      if (due.startsWith(prefix)) map.set(due, [...(map.get(due) ?? []), p]);
    }
    return map;
  }, [pms, y, m]);

  const overdue = (pms ?? []).filter((p) => p.state === "vencido");

  const agenda = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = start.getTime() + 60 * 24 * 3600 * 1000;
    return (pms ?? [])
      .filter((p) => {
        const t = new Date(p.nextDue).getTime();
        return t >= start.getTime() && t <= end;
      })
      .sort((a, b) => a.nextDue.localeCompare(b.nextDue));
  }, [pms]);

  return (
    <div>
      <PageHeader
        title="Calendario del plan de mantenimiento"
        subtitle="Vencimientos de PM por mes y agenda de los próximos 60 días (RD 1616/2009 · planes periódicos)."
        actions={
          <Link to="/pm">
            <Button variant="secondary"><ClipboardList size={15} /> Ver planes</Button>
          </Link>
        }
      />

      {isError ? (
        <ErrorBlock message="No se pudo cargar el calendario de mantenimiento" onRetry={() => refetch()} />
      ) : isLoading ? (
        <LoadingBlock rows={3} />
      ) : (
        <>
          {/* Bandeja de vencidos */}
          {overdue.length > 0 && (
            <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-rose-700">
                <CalendarClock size={15} /> {overdue.length} plan(es) vencido(s) sin ejecutar
              </p>
              <ul className="space-y-1">
                {overdue.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <Link to={`/equipos/${p.equipmentId}`} className="font-medium text-rose-700 hover:underline">{p.equipmentName}</Link>
                    <span className="text-xs text-rose-500">vence {fmtDate(p.nextDue)} · {p.title}</span>
                    {canEdit && (
                      <Button variant="secondary" onClick={() => run.mutate(p.id)} className="!px-2 !py-0.5 !text-xs" disabled={run.isPending}>
                        <Play size={11} /> Ejecutar
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Calendario del mes */}
          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <button onClick={() => setCursor(new Date(y, m - 1, 1))} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50">
                <ChevronLeft size={16} />
              </button>
              <div className="flex items-center gap-3">
                <p className="text-base font-bold capitalize text-slate-800">{MONTHS_ES[m]} {y}</p>
                <button onClick={() => setCursor(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })} className="rounded-full border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">
                  Hoy
                </button>
              </div>
              <button onClick={() => setCursor(new Date(y, m + 1, 1))} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50">
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
              {DOW_ES.map((d) => (
                <div key={d} className="bg-slate-50 px-2 py-1 text-center text-[11px] font-semibold uppercase text-slate-400">{d}</div>
              ))}
              {cells.map((day, i) => {
                if (!day) return <div key={`e${i}`} className="min-h-[92px] bg-white" />;
                const key = fmtDay(day);
                const dayPms = byDay.get(key) ?? [];
                const isToday = key === todayISO;
                return (
                  <div key={key} className={`min-h-[92px] bg-white p-1.5 ${isToday ? "ring-2 ring-inset ring-blue-400" : ""}`}>
                    <p className={`text-right text-xs font-semibold ${isToday ? "text-blue-600" : "text-slate-500"}`}>{day.getDate()}</p>
                    <div className="mt-1 space-y-1">
                      {dayPms.map((p) => (
                        <Link
                          key={p.id}
                          to={`/equipos/${p.equipmentId}`}
                          title={`${p.title} · ${p.equipmentName}`}
                          className={`block truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${chipCls[p.state]}`}
                        >
                          {p.equipmentName}
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Al día</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-400" /> Próximos (7 días)</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-400" /> Vencidos</span>
            </div>
          </div>

          {/* Agenda 60 días */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="mb-3 text-sm font-semibold text-slate-700">Agenda · próximos 60 días ({agenda.length})</p>
            {agenda.length === 0 ? (
              <EmptyState message="No hay vencimientos de PM en los próximos 60 días." />
            ) : (
              <div className="divide-y divide-slate-50">
                {agenda.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    <span className="w-24 font-mono text-xs text-slate-500">{fmtDate(p.nextDue)}</span>
                    <Link to={`/equipos/${p.equipmentId}`} className="font-medium text-blue-700 hover:underline">{p.equipmentName}</Link>
                    {p.inventoryNo && <span className="font-mono text-[11px] text-slate-400">{p.inventoryNo}</span>}
                    <span className="text-xs text-slate-500">{p.title}</span>
                    <span className="text-xs text-slate-400">{p.department}</span>
                    <Badge status={p.state === "al_dia" ? "operativo" : p.state === "proximo" ? "proximo" : "averiado"}>
                      {p.state === "al_dia" ? "Al día" : p.state === "proximo" ? "Próximo" : "Vencido"}
                    </Badge>
                    <span className="text-xs text-slate-400">cada {p.intervalDays} días</span>
                    {canEdit && p.state !== "al_dia" && (
                      <Button variant="secondary" onClick={() => run.mutate(p.id)} disabled={run.isPending} className="!px-2 !py-1 !text-xs">
                        <Play size={11} /> Ejecutar
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}