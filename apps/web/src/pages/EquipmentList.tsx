import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Download, Plus, QrCode, Search, Upload } from "lucide-react";
import type { Equipment, EquipmentImportResult } from "@biomed/shared";
import { apiGet, apiUpload } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, EmptyState, Field, inputCls, Modal, PageHeader } from "../components/ui";
import EquipmentForm from "../components/EquipmentForm";
import { downloadCsv } from "../utils/csv";

export default function EquipmentList() {
  const { hasRole } = useAuth();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [risk, setRisk] = useState("");
  const [dept, setDept] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [includeBaja, setIncludeBaja] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<EquipmentImportResult | null>(null);
  const qc = useQueryClient();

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
    },
  });

  const { data: equipment, isLoading } = useQuery({
    queryKey: ["equipment", includeBaja],
    queryFn: () => apiGet<Equipment[]>(`/api/equipment${includeBaja ? "?includeBaja=true" : ""}`),
  });
  const { data: departments } = useQuery({ queryKey: ["departments"], queryFn: () => apiGet<string[]>("/api/equipment/departments") });

  const filtered = useMemo(() => {
    if (!equipment) return [];
    const needle = q.toLowerCase();
    return equipment.filter((e) => {
      if (status && e.status !== status) return false;
      if (risk && e.riskClass !== risk) return false;
      if (dept && e.department !== dept) return false;
      if (!needle) return true;
      return [e.name, e.brand, e.model, e.serial, e.inventoryNo, e.department]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle));
    });
  }, [equipment, q, status, risk, dept]);

  const canEdit = hasRole("admin", "tecnico");

  function exportCsv() {
    if (!equipment) return;
    downloadCsv(
      "inventario-biomed.csv",
      ["Nombre", "Marca", "Modelo", "Serie", "Inventario", "Categoría", "Riesgo", "Servicio", "Ubicación", "Estado", "GMDN", "UMDNS", "Adquisición", "Garantía"],
      equipment.map((e) => [e.name, e.brand, e.model, e.serial, e.inventoryNo, e.category, e.riskClass, e.department, e.location, e.status, e.gmdn, e.umdns, e.purchaseDate, e.warrantyUntil])
    );
  }

  return (
    <div>
      <PageHeader
        title="Inventario de equipos"
        subtitle={`${equipment?.length ?? 0} equipos registrados · ${filtered.length} mostrados`}
        actions={
          <div className="flex gap-2">
            {equipment && equipment.length > 0 && (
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

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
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
        <p className="text-sm text-slate-400">Cargando…</p>
      ) : filtered.length === 0 ? (
        <EmptyState message="No hay equipos con esos filtros. Registra el primero." />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Equipo</th>
                <th className="px-4 py-3">Marca / Modelo</th>
                <th className="px-4 py-3">Servicio</th>
                <th className="px-4 py-3">Riesgo</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Serie</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link to={`/equipos/${e.id}`} className="font-medium text-blue-700 hover:underline">{e.name}</Link>
                      <Link to={`/equipos/${e.id}`} title="Ver etiqueta QR imprimible del equipo">
                        <QrCode size={14} className="text-slate-300 transition hover:text-blue-600" />
                      </Link>
                    </div>
                    <p className="text-xs text-slate-400">{e.category}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{e.brand} <span className="text-slate-400">{e.model}</span></td>
                  <td className="px-4 py-3">
                    {e.department}
                    <p className="text-xs text-slate-400">{e.location}</p>
                  </td>
                  <td className="px-4 py-3"><Badge status={e.riskClass}>{e.riskClass}</Badge></td>
                  <td className="px-4 py-3"><Badge status={e.status} /></td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{e.serial}</td>
                </tr>
              ))}
            </tbody>
          </table>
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