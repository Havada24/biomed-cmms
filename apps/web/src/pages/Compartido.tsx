import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookMarked, BarChart3, Download, Package, ShieldCheck } from "lucide-react";
import type { AnualRd1616, Dashboard, Paged } from "@biomed/shared";
import { useParams } from "react-router-dom";
import { apiGet } from "../api";
import { Badge, Card, EmptyState, fmtDate, LoadingBlock } from "../components/ui";

type PublicCert = { id: number; type: string; refNo: string | null; signer: string; createdAt: string; storedName: string; entityName: string | null };
type PublicEq = { id: number; name: string; brand: string; model: string; serial: string; inventoryNo: string | null; department: string; location: string | null; riskClass: string; status: string };

function pctLabel(pct: number): string {
  return `${pct.toLocaleString("es-ES")}%`;
}

/**
 * Vista de auditoría externa (solo lectura, sin login): el token lo genera un
 * administrador en Configuración y caduca. Muestra resumen del parque, informe
 * anual RD 1616/2009, inventario y libro de certificados.
 */
export default function Compartido() {
  const { token } = useParams<{ token: string }>();
  const [tab, setTab] = useState<"resumen" | "anual" | "inventario" | "certificados">("resumen");

  const base = useMemo(() => (token ? `/api/share/${token}` : null), [token]);

  const resumen = useQuery({
    queryKey: ["share", token, "resumen"],
    queryFn: () => apiGet<Pick<Dashboard, "equipment">>(`${base}/resumen`),
    enabled: Boolean(base),
    retry: false,
  });
  const anual = useQuery({
    queryKey: ["share", token, "anual"],
    queryFn: () => apiGet<AnualRd1616>(`${base}/anual`),
    enabled: Boolean(base),
    retry: false,
  });
  const inventario = useQuery({
    queryKey: ["share", token, "equipment"],
    queryFn: () => apiGet<Paged<PublicEq>>(`${base}/equipment?page=1&pageSize=100`),
    enabled: Boolean(base),
    retry: false,
  });
  const certs = useQuery({
    queryKey: ["share", token, "certificados"],
    queryFn: () => apiGet<Paged<PublicCert>>(`${base}/certificados?page=1&pageSize=100`),
    enabled: Boolean(base),
    retry: false,
  });

  const invalid = resumen.isError || anual.isError || inventario.isError || certs.isError;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><ShieldCheck size={22} /></div>
        <div>
          <h1 className="text-xl font-bold text-slate-800">Consulta de auditoría</h1>
          <p className="text-sm text-slate-500">
            Acceso externo de solo lectura · vigilancia reglamentaria ISO 9001 / RD 1616/2009
          </p>
        </div>
      </div>

      {!token ? (
        <EmptyState message="Falta el token de auditoría en la URL." />
      ) : invalid ? (
        <EmptyState message="Enlace de auditoría no válido o caducado. Solicítalo de nuevo al administrador." />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap gap-1.5">
            {(
              [
                ["resumen", "Resumen", Package],
                ["anual", "Informe anual RD 1616/2009", BarChart3],
                ["inventario", "Inventario", Package],
                ["certificados", "Libro de certificados", BookMarked],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${tab === key ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-300 hover:bg-slate-50"}`}
              >
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          {tab === "resumen" && (resumen.isLoading ? (
            <LoadingBlock rows={3} />
          ) : (
            resumen.data && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Card title="Parque biomédico">
                <div className="grid grid-cols-2 gap-3">
                  <Stat k="Total equipos" v={String(resumen.data.equipment.total)} />
                  <Stat k="Operativos" v={String(resumen.data.equipment.operativo)} />
                  <Stat k="Averiados" v={String(resumen.data.equipment.averiado)} />
                  <Stat k="En mantenimiento" v={String(resumen.data.equipment.enMantenimiento)} />
                </div>
              </Card>
              <Card title="Por servicio">
                <ul className="space-y-1.5">
                  {Object.entries(resumen.data.equipment.porServicio).map(([s, n]) => (
                    <li key={s} className="flex items-center justify-between text-sm">
                      <span className="text-slate-600">{s}</span>
                      <span className="font-semibold text-slate-800">{n}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          )
          )
        )}

          {tab === "anual" && anual.data && (
            <Card title={`Informe anual de verificaciones — ${anual.data.year}`}>
              <p className="mb-3 text-xs text-slate-500">
                Cobertura de verificaciones de seguridad de equipos electromédicos (RD 1616/2009) en el año en curso.
              </p>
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
                  {anual.data.porServicio.map((r) => (
                    <tr key={r.department} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-medium text-slate-700">{r.department}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{r.total}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{r.verificados}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{r.pendientes}</td>
                      <td className="px-3 py-2 text-right">
                        <Badge status={r.pct >= 90 ? "operativo" : r.pct >= 60 ? "proximo" : "averiado"}>{pctLabel(r.pct)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200">
                  <tr className="bg-slate-50 font-semibold text-slate-800">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2 text-right">{anual.data.totales.total}</td>
                    <td className="px-3 py-2 text-right">{anual.data.totales.verificados}</td>
                    <td className="px-3 py-2 text-right">{anual.data.totales.pendientes}</td>
                    <td className="px-3 py-2 text-right">{pctLabel(anual.data.totales.pct)}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>
          )}

          {tab === "inventario" && inventario.data && (
            <Card title={`Inventario (${inventario.data.total})`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Equipo</th>
                      <th className="px-3 py-2">Servicio</th>
                      <th className="px-3 py-2">Ubicación</th>
                      <th className="px-3 py-2">Riesgo</th>
                      <th className="px-3 py-2">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inventario.data.items.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-700">{e.name}</p>
                          <p className="text-xs text-slate-400">{e.brand} {e.model} · {e.serial}{e.inventoryNo ? ` · Inv ${e.inventoryNo}` : ""}</p>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{e.department}</td>
                        <td className="px-3 py-2 text-slate-600">{e.location ?? "—"}</td>
                        <td className="px-3 py-2 capitalize text-slate-600">{e.riskClass}</td>
                        <td className="px-3 py-2"><Badge status={e.status}>{e.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {tab === "certificados" && certs.data && (
            <Card title={`Libro de certificados (${certs.data.total})`}>
              {certs.data.items.length === 0 ? (
                <EmptyState message="Sin certificados en el libro." />
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Referencia</th>
                      <th className="px-3 py-2">Tipo</th>
                      <th className="px-3 py-2">Equipo / Instrumento</th>
                      <th className="px-3 py-2">Firmado por</th>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2 text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {certs.data.items.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono text-xs text-slate-700">{c.refNo ?? "—"}</td>
                        <td className="px-3 py-2">
                          <Badge status={c.type === "verificacion" ? "operativo" : "proximo"}>
                            {c.type === "verificacion" ? "Verificación" : "Calibración"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-700">{c.entityName ?? "—"}</td>
                        <td className="px-3 py-2 text-slate-600">{c.signer}</td>
                        <td className="px-3 py-2 text-slate-500">{fmtDate(c.createdAt)}</td>
                        <td className="px-3 py-2 text-right">
                          <a
                            href={`/api/share/${token}/file/${c.storedName}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-50"
                          >
                            <Download size={13} /> PDF
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{k}</p>
      <p className="text-xl font-bold text-slate-800">{v}</p>
    </div>
  );
}