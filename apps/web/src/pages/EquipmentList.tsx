import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Download, Plus, QrCode, Search, Upload } from "lucide-react";
import type { Equipment, EquipmentImportResult, Paged } from "@biomed/shared";
import { apiGet, apiUpload } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, EmptyState, Field, inputCls, Modal, PageHeader, Pagination } from "../components/ui";
import { SortableTh, type SortDir } from "../components/useSortableRows";
import { useToast } from "../components/Toast";
import EquipmentForm from "../components/EquipmentForm";
import { downloadCsv } from "../utils/csv";

const PAGE_SIZE = 25;
const SORTABLE_COLS = ["name", "brand", "department", "riskClass", "status", "serial"];

export default function EquipmentList() {
  const { hasRole } = useAuth();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [risk, setRisk] = useState("");
  const [dept, setDept] = useState("");
  const [includeBaja, setIncludeBaja] = useState(false);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<string | null>("name");
  const [dir, setDir] = useState<SortDir>("asc");
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<EquipmentImportResult | null>(null);
  const qc = useQueryClient();
  const toast = useToast();

  // Cualquier cambio de filtro/búsqueda vuelve a la primera página
  useEffect(() => {
    setPage(1);
  }, [q, status, risk, dept, includeBaja, sortKey, dir]);

  const toggleSort = (k: string) => {
    if (sortKey === k) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setDir("asc");
    }
  };

  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (q.trim()) params.set("q", q.trim());
  if (dept) params.set("department", dept);
  if (status) params.set("status", status);
  if (risk) params.set("riskClass", risk);
  if (includeBaja) params.set("includeBaja", "true");
  if (sortKey && SORTABLE_COLS.includes(sortKey)) {
    params.set("sort", sortKey);
    params.set("dir", dir);
  }

  const runImport = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return apiUpload<EquipmentImportResult>("/api/equipment/import", fd);
    },
    onSuccess: (res) => {
      setImportResult(res);
      qc.invalidateQueries({ queryKey: ["equipment"] });
      qc.invalidateQueries({ queryKey: ["departments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(`${res.creados} equipos importados de ${res.totales}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Error al importar el CSV"),
  });

  const { data, isLoading } = useQuery({
    queryKey: ["equipment", params.toString()],
    queryFn: () => apiGet<Paged<Equipment>>(`/api/equipment?${params.toString()}`),
  });
  const { data: departments } = useQuery({ queryKey: ["departments"], queryFn: () => apiGet<string[]>("/api/equipment/departments") });

  const equipment = data?.items ?? [];
  const total = data?.total ?? 0;
  const canEdit = hasRole("admin", "tecnico");

  /** La exportación CSV descarga el parque completo bajo demanda (no la página actual). */
  async function exportCsv() {
    try {
      const all = await apiGet<Equipment[]>("/api/equipment");
      downloadCsv(
        "inventario-biomed.csv",
        ["Nombre", "Marca", "Modelo", "Serie", "Inventario", "Categoría", "Riesgo", "Servicio", "Ubicación", "Estado", "GMDN", "UMDNS", "Adquisición", "Garantía"],
        all.map((e) => [e.name, e.brand, e.model, e.serial, e.inventoryNo, e.category, e.riskClass, e.department, e.location, e.status, e.gmdn, e.umdns, e.purchaseDate, e.warrantyUntil])
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo exportar el CSV");
    }
  }

  return (
    <div>
      <PageHeader
        title="Inventario de equipos"
        subtitle={`${total} equipos en el resultado (página ${page})`}
        actions={
          <div className="flex flex-wrap gap-2">
            {total > 0 && (
              <Button variant="secondary" onClick={exportCsv}>
                <Download size={15} /> Exportar CSV
              </Button>
            )}
            {canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Nuevo equipo</Button>}
            {canEdit && (
              <Button variant="secondary" onClick={() => { setImportOpen(true); setImportFile(null); setImportResult(null); }}>
                <Upload size={15} /> Importar CSV
              </Button>
            )}
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-9`} placeholder="Buscar por nombre, marca, serie…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Field label="Servicio">
          <select className={inputCls} value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Todos</option>
            {departments?.map((d) => <option key={d}>{d}</option>)}
          </select>
        </Field>
        <Field label="Estado">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option>
            {["operativo", "averiado", "en_mantenimiento", "fuera_de_servicio", "baja"].map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Riesgo">
          <select className={inputCls} value={risk} onChange={(e) => setRisk(e.target.value)}>
            <option value="">Todos</option>
            <option value="alto">Alto</option><option value="medio">Medio</option><option value="bajo">Bajo</option>
          </select>
        </Field>
      </div>

      <label className="mb-3 flex items-center gap-2 text-xs text-slate-500">
        <input type="checkbox" checked={includeBaja} onChange={(e) => setIncludeBaja(e.target.checked)} className="h-4 w-4 accent-blue-600" />
        Incluir equipos dados de baja (expediente archivado)
      </label>

      {isLoading ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando…</p>
      ) : equipment.length === 0 ? (
        <EmptyState
          message="No hay equipos con esos filtros. Registra el primero."
          action={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo equipo</Button>}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/70 dark:bg-slate-900">
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                <tr>
                  <SortableTh k="name" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-4 py-3 text-left">Equipo</SortableTh>
                  <SortableTh k="brand" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-4 py-3 text-left">Marca / Modelo</SortableTh>
                  <SortableTh k="department" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-4 py-3 text-left">Servicio</SortableTh>
                  <SortableTh k="riskClass" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-4 py-3 text-left">Riesgo</SortableTh>
                  <SortableTh k="status" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-4 py-3 text-left">Estado</SortableTh>
                  <SortableTh k="serial" sortKey={sortKey} dir={dir} onToggle={toggleSort} className="px-4 py-3 text-left">Serie</SortableTh>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {equipment.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link to={`/equipos/${e.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">{e.name}</Link>
                        <Link to={`/equipos/${e.id}`} title="Ver etiqueta QR imprimible del equipo">
                          <QrCode size={14} className="text-slate-300 transition hover:text-blue-600 dark:text-slate-600" />
                        </Link>
                      </div>
                      <p className="text-xs text-slate-400">{e.category}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{e.brand} <span className="text-slate-400 dark:text-slate-500">{e.model}</span></td>
                    <td className="px-4 py-3">
                      {e.department}
                      <p className="text-xs text-slate-400">{e.location}</p>
                    </td>
                    <td className="px-4 py-3"><Badge status={e.riskClass}>{e.riskClass}</Badge></td>
                    <td className="px-4 py-3"><Badge status={e.status} /></td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">{e.serial}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} total={total} pageSize={PAGE_SIZE} onChange={setPage} />
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo equipo" wide>
        <EquipmentForm onDone={() => setCreateOpen(false)} />
      </Modal>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Importación masiva de equipos (CSV)">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Sube un CSV con cabecera. Columnas obligatorias: <b>nombre, marca, modelo, serie</b>. Opcionales: inventario,
            categoria, riesgo (alto/medio/bajo), estado, servicio, ubicacion, proveedor, fechacompra, garantiahasta, notas.
            Separador ";" o ",". Cualquier fila con errores se salta sin bloquear el resto.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              accept=".csv,text/csv"
              className={inputCls}
              onChange={(e) => { setImportFile(e.target.files?.[0] ?? null); setImportResult(null); }}
            />
            <Button variant="secondary" onClick={downloadTemplate}><Download size={14} /> Plantilla</Button>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => importFile && runImport.mutate(importFile)} disabled={!importFile || runImport.isPending}>
              <Upload size={14} /> {runImport.isPending ? "Importando…" : "Importar"}
            </Button>
          </div>
          {runImport.isError && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{(runImport.error as Error).message}</p>
          )}
          {importResult && (
            <div className={`rounded-lg border px-3 py-2 text-xs ${importResult.errores.length > 0 ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
              <p className="font-medium">{importResult.creados} equipos creados de {importResult.totales}.</p>
              {importResult.errores.length > 0 && (
                <ul className="mt-2 max-h-36 space-y-0.5 overflow-auto">
                  {importResult.errores.map((e, i) => (
                    <li key={i}>Fila {e.fila}: {e.mensaje}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

function downloadTemplate() {
  downloadCsv(
    "plantilla-equipos.csv",
    ["nombre", "marca", "modelo", "serie", "inventario", "categoria", "riesgo", "estado", "servicio", "ubicacion", "proveedor", "fechacompra", "garantiahasta", "notas"],
    [["Electrocardiógrafo", "Nihon Kohden", "ECG-1350", "NK-0001", "INV-001", "Electromedicina", "medio", "operativo", "Cardiología", "Planta 1", "Proveedor SA", "2024-01-15", "2027-01-15", "Equipo de ejemplo"]]
  );
}