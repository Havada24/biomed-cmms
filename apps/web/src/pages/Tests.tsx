import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Papa from "papaparse";
import { FileUp, Plus } from "lucide-react";
import type { Equipment, TestResult, TestImportRow } from "@biomed/shared";
import { testImportRow } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, humanize, inputCls, Modal, PageHeader } from "../components/ui";

type TestWithEquipment = TestResult;

export default function Tests() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const canEdit = hasRole("admin", "tecnico");

  const { data: tests } = useQuery({ queryKey: ["tests"], queryFn: () => apiGet<TestWithEquipment[]>("/api/tests") });

  const create = useMutation({
    mutationFn: (body: unknown) => apiPost("/api/tests", body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["tests"] }); qc.invalidateQueries({ queryKey: ["equipment"] }); setCreateOpen(false); },
  });

  return (
    <div>
      <PageHeader
        title="Verificaciones IEC 62353"
        subtitle="Seguridad eléctrica y pruebas funcionales de equipos electromédicos."
        actions={canEdit && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(true)}><FileUp size={15} /> Importar CSV</Button>
            <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Registrar test</Button>
          </div>
        )}
      />

      {!tests || tests.length === 0 ? (
        <EmptyState message="Sin verificaciones registradas. Importa resultados desde tu analizador." />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Equipo</th>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Prueba</th>
                <th className="px-4 py-3">Analizador</th>
                <th className="px-4 py-3">Valor</th>
                <th className="px-4 py-3">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tests.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-700">{t.equipmentName}</td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(t.testedAt)}</td>
                  <td className="px-4 py-3 capitalize text-slate-600">{humanize(t.method)}<p className="text-xs text-slate-400">{t.standard}</p></td>
                  <td className="px-4 py-3 text-xs text-slate-500">{t.testerBrand} {t.testerModel}</td>
                  <td className="px-4 py-3">{t.value != null ? `${t.value} ${t.unit ?? ""}` : "—"}</td>
                  <td className="px-4 py-3"><Badge status={t.passed ? "operativo" : "averiado"}>{t.passed ? "Aprobado" : "No aprobado"}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Registrar verificación">
        <TestForm onDone={(body) => create.mutate(body)} />
      </Modal>
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Importar resultados (CSV de analizador)" wide>
        <ImportForm onDone={() => { qc.invalidateQueries({ queryKey: ["tests"] }); setImportOpen(false); }} />
      </Modal>
    </div>
  );
}

function TestForm({ onDone }: { onDone: (body: unknown) => void }) {
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const [f, setF] = useState({
    equipmentId: 0, testedAt: new Date().toISOString().slice(0, 10), testerBrand: "Rigel", testerModel: "62353+",
    method: "fuga_directa", value: "", unit: "µA", limit: "", passed: true, notes: "", standard: "IEC/EN 62353", operator: "",
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); onDone({ ...f, equipmentId: Number(f.equipmentId), value: f.value === "" ? null : Number(f.value), limit: f.limit === "" ? null : Number(f.limit), testedAt: new Date(f.testedAt).toISOString() }); }} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Equipo" required>
          <select className={inputCls} value={f.equipmentId} onChange={(e) => setF({ ...f, equipmentId: Number(e.target.value) })}>
            <option value={0}>—</option>
            {equipment?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        <Field label="Fecha" required>
          <input type="date" className={inputCls} value={f.testedAt} onChange={(e) => setF({ ...f, testedAt: e.target.value })} />
        </Field>
        <Field label="Analizador (marca)">
          <input className={inputCls} value={f.testerBrand} onChange={(e) => setF({ ...f, testerBrand: e.target.value })} />
        </Field>
        <Field label="Analizador (modelo)">
          <input className={inputCls} value={f.testerModel} onChange={(e) => setF({ ...f, testerModel: e.target.value })} />
        </Field>
        <Field label="Prueba">
          <select className={inputCls} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {["tierra", "fuga_directa", "fuga_diferencial", "aislamiento", "funcional", "visual", "otros"].map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Norma">
          <input className={inputCls} value={f.standard} onChange={(e) => setF({ ...f, standard: e.target.value })} />
        </Field>
        <Field label="Valor medido">
          <input type="number" step="any" className={inputCls} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
        </Field>
        <Field label="Unidad">
          <input className={inputCls} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
        </Field>
        <Field label="Límite">
          <input type="number" step="any" className={inputCls} value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} />
        </Field>
        <Field label="Técnico">
          <input className={inputCls} value={f.operator} onChange={(e) => setF({ ...f, operator: e.target.value })} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={f.passed} onChange={(e) => setF({ ...f, passed: e.target.checked })} /> Aprobado
      </label>
      <div className="flex justify-end"><Button type="submit" disabled={!f.equipmentId}>Registrar</Button></div>
    </form>
  );
}

function ImportForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const [preview, setPreview] = useState<TestImportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [serialCol, setSerialCol] = useState("");

  const importCsv = async (file: File) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const rows = res.data as Array<Record<string, string>>;
        if (rows.length === 0) { setError("El CSV está vacío"); return; }
        setSerialCol(Object.keys(rows[0]).find((k) => /serie|serial/i.test(k)) ?? "");
        const parsed: Array<TestImportRow & { equipmentId: number }> = [];
        for (const r of rows) {
          const eq = equipment?.find((e) => e.serial === (r.serial ?? r.serie ?? r["Nº serie"] ?? "").trim());
          const raw = {
            equipmentId: eq?.id ?? 0,
            testedAt: new Date(r.fecha ?? r.date ?? new Date().toISOString().slice(0, 10)).toISOString(),
            tester: (r.analizador ?? r.tester ?? "Importado").trim(),
            method: "otros",
            value: Number(r.valor ?? r.value) || null,
            unit: (r.unidad ?? r.unit ?? "").trim(),
            limit: Number(r.limite ?? r.limit) || null,
            passed: /^(ok|pass|aprob|1|true|si)$/i.test((r.resultado ?? r.passed ?? "aprobado").trim()),
            notes: (r.notas ?? r.notes ?? "").trim() || null,
            operator: (r.tecnico ?? r.operator ?? "import").trim(),
          };
          const parsedRow = testImportRow.safeParse(raw);
          if (parsedRow.success) parsed.push(parsedRow.data as TestImportRow & { equipmentId: number });
        }
        setPreview(parsed);
        if (parsed.length === 0) setError("No se pudo mapear ninguna fila a un equipo por nº de serie.");
      },
    });
  };

  const upload = useMutation({
    mutationFn: () => apiPost<{ imported: number; skipped: number }>("/api/tests/import", { rows: preview.filter((r) => r.equipmentId) }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      setPreview([]);
      setError(`✅ ${res.imported} importados${res.skipped ? `, ${res.skipped} omitidos` : ""}`);
      if (fileRef.current) fileRef.current.value = "";
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Error al importar"),
  });

  const unmapped = preview.filter((r) => !r.equipmentId).length;

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        Sube el CSV exportado por tu analizador (Rigel, Fluke…). Se empareja con el inventario por <b>nº de serie</b>.
      </p>
      <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
      {serialCol && <p className="text-xs text-slate-500">Columna de serie detectada: <b>{serialCol}</b></p>}
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {preview.length > 0 && (
        <Card title={`Vista previa — ${preview.length - unmapped} filas válidas${unmapped ? `, ${unmapped} sin emparejar` : ""}`}>
          <div className="max-h-64 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-2 py-1">Equipo</th><th className="px-2 py-1">Fecha</th>
                  <th className="px-2 py-1">Valor</th><th className="px-2 py-1">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i} className={r.equipmentId ? "" : "bg-rose-50 text-rose-600"}>
                    <td className="px-2 py-1">{equipment?.find((e) => e.id === r.equipmentId)?.name ?? "⚠ sin emparejar"}</td>
                    <td className="px-2 py-1">{fmtDate(r.testedAt)}</td>
                    <td className="px-2 py-1">{r.value} {r.unit}</td>
                    <td className="px-2 py-1"><Badge status={r.passed ? "operativo" : "averiado"}>{r.passed ? "OK" : "NOK"}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex justify-end">
            <Button onClick={() => upload.mutate()} disabled={preview.length === unmapped}>Importar {preview.length - unmapped} resultados</Button>
          </div>
        </Card>
      )}
    </div>
  );
}