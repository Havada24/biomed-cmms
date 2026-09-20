import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, BellRing, CalendarClock, PackageX } from "lucide-react";
import type { Alerts } from "@biomed/shared";
import { apiGet } from "../api";
import { useAuth } from "../auth";

/**
 * Barra de alertas global: PM/calibraciones vencidos o próximas,
 * avisos abiertos, OTs sin cerrar, repuestos bajo mínimo,
 * garantías vencidas y contratos a punto de vencer.
 */
export default function AlertStrip() {
  const { hasRole } = useAuth();
  const { data } = useQuery({
    queryKey: ["alerts"],
    queryFn: () => apiGet<Alerts>("/api/alerts"),
    refetchInterval: 60_000,
  });

  if (!data) return null;

  const urgent = data.pmVencidos.length + data.calVencidos.length + data.avisosAbiertos.length + data.garantiasVencidas.length;
  const soon = data.pmProximos.length + data.calProximos.length + data.contratosProximos.length + data.partsBajoMinimo.length;

  if (urgent === 0 && soon === 0) return null;

  return (
    <div className="sticky top-0 z-30 border-b border-slate-200 bg-gradient-to-r from-amber-50 to-orange-50 px-8 py-2 shadow-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        {urgent > 0 && (
          <span className="flex items-center gap-1.5 font-semibold text-rose-700">
            <AlertTriangle size={15} />
            {urgent} pendientes
          </span>
        )}
        {soon > 0 && (
          <span className="flex items-center gap-1.5 font-medium text-amber-700">
            <CalendarClock size={15} />
            {soon} próximas (7/30 días)
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-4 text-xs">
          {data.pmVencidos.length > 0 && (
            <Link to="/pm" className="text-rose-600 underline-offset-2 hover:underline">
              {data.pmVencidos.length} PM vencido(s)
            </Link>
          )}
          {data.pmProximos.length > 0 && (
            <Link to="/pm" className="text-amber-700 underline-offset-2 hover:underline">
              {data.pmProximos.length} PM próximo(s)
            </Link>
          )}
          {data.calVencidos.length > 0 && (
            <Link to="/calibracion" className="text-rose-600 underline-offset-2 hover:underline">
              {data.calVencidos.length} calibración(es) vencida(s)
            </Link>
          )}
          {data.calProximos.length > 0 && (
            <Link to="/calibracion" className="text-amber-700 underline-offset-2 hover:underline">
              {data.calProximos.length} calibración(es) próxima(s)
            </Link>
          )}
          {data.avisosAbiertos.length > 0 && (
            <Link to="/avisos" className="flex items-center gap-1 text-indigo-600 underline-offset-2 hover:underline">
              <BellRing size={13} /> {data.avisosAbiertos.length} aviso(s) abierto(s)
            </Link>
          )}
          {data.otAbiertas.length > 0 && (
            <Link to="/ordenes" className="text-slate-600 underline-offset-2 hover:underline">
              {data.otAbiertas.length} OT(s) abierta(s)
            </Link>
          )}
          {data.garantiasVencidas.length > 0 && (
            <Link to="/equipos" className="flex items-center gap-1 text-rose-600 underline-offset-2 hover:underline">
              <PackageX size={13} /> {data.garantiasVencidas.length} garantía(s) vencida(s)
            </Link>
          )}
          {hasRole("admin", "tecnico") && data.partsBajoMinimo.length > 0 && (
            <Link to="/repuestos" className="flex items-center gap-1 text-rose-600 underline-offset-2 hover:underline">
              <PackageX size={13} /> {data.partsBajoMinimo.length} repuesto(s) bajo mínimo
            </Link>
          )}
          {hasRole("admin", "tecnico") && data.contratosProximos.length > 0 && (
            <Link to="/contratos" className="flex items-center gap-1 text-amber-700 underline-offset-2 hover:underline">
              <CalendarClock size={13} /> {data.contratosProximos.length} contrato(s) a vencer
            </Link>
          )}
        </span>
      </div>
    </div>
  );
}