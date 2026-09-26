import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Papa from "papaparse";
import { FileText, FileUp, Layers, Plus, Search } from "lucide-react";
import type { Equipment, TestResult, TestImportRow, TestTemplate, Paged } from "@biomed/shared";
import { testImportRow, TEST_METHOD } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Badge, Button, Card, EmptyState, Field, fmtDate, humanize, inputCls, Modal, PageHeader, Pagination } from "../components/ui";
import { SortableTh, useSortableRows } from "../components/useSortableRows";
import { useToast } from "../components/Toast";
import CertificateModal from "../components/CertificateModal";

type TestWithEquipment = TestResult;

export default function Tests() {
  const { hasRole, user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [certFor, setCertFor] = useState<TestResult | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const canEdit = hasRole("admin", "tecnico");

  const { data: testPage } = useQuery({
    queryKey: ["tests", q, page],
    queryFn: () => apiGet<Paged<TestWithEquipment>>(`/api/tests?page=${page}&pageSize=25${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  });
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });

  const items = testPage?.items ?? [];
  const { sorted: rows, sortKey, dir, toggle } = useSortableRows(items, { key: "testedAt", dir: "desc" });

  const create = useMutation({
    mutationFn: (body: unknown) => apiPost("/api/tests", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      qc.invalidateQueries({ queryKey: ["equipment"] });
      toast.success("Verificación registrada");
      setCreateOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo registrar la verificación"),
  });

  const certEquipment = useMemo(() => (certFor ? equipment?.find((e) => e.id === certFor.equipmentId) : undefined), [certFor, equipment]);

  return (
    <div>
      <PageHeader
        title="Verificaciones IEC 62353"
        subtitle="Seguridad eléctrica y pruebas funcionales de equipos electromédicos."
        actions={canEdit && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(true)}><FileUp size={15} /> Importar CSV</Button>
            <Button variant="secondary" onClick={() => setTemplateOpen(true)}><Layers size={15} /> Verificar por plantilla</Button>
            <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Registrar test</Button>
          </div>
        )}
      />

      <div className="mb-4 flex justify-end">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="w-72 rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            placeholder="Buscar equipo, inventario, prueba, técnico…"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          message="Sin verificaciones registradas. Importa resultados desde tu analizador."
          action={canEdit && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setImportOpen(true)}><FileUp size={15} /> Importar CSV</Button>
              <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Registrar test</Button>
            </div>
          )}
        />
      ) : (
        <div className="max-h-[65vh] overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/70 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <tr>
                <SortableTh k="equipmentName" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-4 py-3 text-left">Equipo</SortableTh>
                <SortableTh k="testedAt" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-4 py-3 text-left">Fecha</SortableTh>
                <SortableTh k="method" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-4 py-3 text-left">Prueba</SortableTh>
                <SortableTh k="testerBrand" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-4 py-3 text-left">Analizador</SortableTh>
                <SortableTh k="value" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-4 py-3 text-left">Valor</SortableTh>
                <SortableTh k="passed" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-4 py-3 text-left">Resultado</SortableTh>
                {canEdit && <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Certificado</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-700">{t.equipmentName}</td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(t.testedAt)}</td>
                  <td className="px-4 py-3 capitalize text-slate-600">{humanize(t.method)}<p className="text-xs text-slate-400">{t.standard}</p></td>
                  <td className="px-4 py-3 text-xs text-slate-500">{t.testerBrand} {t.testerModel}</td>
                  <td className="px-4 py-3">{t.value != null ? `${t.value} ${t.unit ?? ""}` : "—"}</td>
                  <td className="px-4 py-3"><Badge status={t.passed ? "operativo" : "averiado"}>{t.passed ? "Aprobado" : "No aprobado"}</Badge></td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setCertFor(t)}
                        className="rounded-lg border border-emerald-300 px-2 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-50"
                        title="Generar certificado PDF firmado"
                      >
                        <FileText size={13} className="mr-1 inline" /> Certificado
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {testPage && <Pagination page={testPage.page} total={testPage.total} pageSize={testPage.pageSize} onChange={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }} />}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Registrar verificación">
        <TestForm onDone={(body) => create.mutate(body)} />
      </Modal>
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Importar resultados (CSV de analizador)" wide>
        <ImportForm onDone={() => { qc.invalidateQueries({ queryKey: ["tests"] }); setImportOpen(false); }} />
      </Modal>

      {templateOpen && (
        <TemplateRunModal
          onClose={() => setTemplateOpen(false)}
          onDone={() => {
            qc.invalidateQueries({ queryKey: ["tests"] });
            qc.invalidateQueries({ queryKey: ["equipment"] });
            setTemplateOpen(false);
          }}
        />
      )}

      {certFor && certEquipment && (
        <CertificateModal
          type="verificacion"
          refId={certFor.id}
          title={`Certificado de verificación — ${certFor.equipmentName}`}
          build={({ signer, signatureUrl, center }) =>
            import("../utils/pdf").then((m) =>
              m.verificationCertificate({ equipment: certEquipment!, test: certFor!, signer, signatureUrl, center })
            )
          }
          onClose={() => setCertFor(null)}
        />
      )}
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
            {TEST_METHOD.map((m) => <option key={m} value={m}>{humanize(m)}</option>)}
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

// ── Verificación por plantilla 62353 con límites reglamentarios ────────
function TemplateRunModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: equipment } = useQuery({ queryKey: ["equipment"], queryFn: () => apiGet<Equipment[]>("/api/equipment") });
  const { data: templates, isLoading: tmplLoading } = useQuery({
    queryKey: ["test-templates"],
    queryFn: () => apiGet<TestTemplate[]>("/api/test-templates"),
  });

  const [equipmentId, setEquipmentId] = useState(0);
  const [templateId, setTemplateId] = useState(0);
  const [meta, setMeta] = useState({
    testedAt: new Date().toISOString().slice(0, 10),
    testerBrand: "Rigel",
    testerModel: "62353+",
    operator: user?.name ?? "",
  });
  const [values, setValues] = useState<Record<number, string>>({});
  const [manualPass, setManualPass] = useState<Record<number, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  const template = templates?.find((t) => t.id === templateId);

  const passFor = (i: number) => {
    const check = template!.checks[i];
    const v = values[i];
    if (v === undefined || v === "") return manualPass[i] ?? false;
    const num = Number(v);
    if (check.limit == null) return manualPass[i] ?? false;
    return check.direction === "max" ? num <= check.limit : num >= check.limit;
  };

  const run = useMutation({
    mutationFn: () => {
      const rows = template!.checks.map((check, i) => {
        const raw = values[i];
        const value = raw === undefined || raw === "" ? null : Number(raw);
        const manual = check.limit == null || value == null;
        const passed = manual ? manualPass[i] ?? false : passFor(i);
        return {
          equipmentId,
          testedAt: new Date(meta.testedAt).toISOString(),
          testerBrand: meta.testerBrand || "—",
          testerModel: meta.testerModel || "—",
          standard: "IEC/EN 62353",
          method: check.method,
          value,
          unit: check.unit,
          limit: check.limit,
          passed,
          operator: meta.operator || "—",
          label: check.label,
          direction: check.direction,
        };
      });
      return apiPost<{ inserted: number }>("/api/tests/batch", { rows });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      toast.success(`${res.inserted} pruebas registradas por plantilla`);
      onDone();
    },
    onError: (e) => setErr(e instanceof Error ? e.message : "Error al registrar"),
  });

  const previewsChecked = template?.checks.every((c, i) => (c.limit == null || values[i] === undefined || values[i] === "") ? manualPass[i] : passFor(i)) ?? false;

  return (
    <Modal open onClose={onClose} title="Verificación por plantilla (límites precargados)" wide>
      <div className="space-y-4">
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Carga una plantilla por familia de equipo y registra de una vez todas las pruebas con sus límites reglamentarios (UNE-EN 62353).
        </p>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Equipo" required>
            <select className={inputCls} value={equipmentId} onChange={(e) => setEquipmentId(Number(e.target.value))}>
              <option value={0}>— Selecciona —</option>
              {equipment?.map((e) => <option key={e.id} value={e.id}>{e.name} — {e.brand} {e.model}</option>)}
            </select>
          </Field>
          <Field label="Plantilla" required>
            <select className={inputCls} value={templateId} onChange={(e) => { setTemplateId(Number(e.target.value)); setValues({}); setManualPass({}); }}>
              <option value={0}>— Selecciona —</option>
              {templates?.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.category})</option>)}
            </select>
          </Field>
          <Field label="Fecha" required>
            <input type="date" className={inputCls} value={meta.testedAt} onChange={(e) => setMeta({ ...meta, testedAt: e.target.value })} />
          </Field>
          <Field label="Técnico" required>
            <input className={inputCls} value={meta.operator} onChange={(e) => setMeta({ ...meta, operator: e.target.value })} />
          </Field>
          <Field label="Analizador (marca)">
            <input className={inputCls} value={meta.testerBrand} onChange={(e) => setMeta({ ...meta, testerBrand: e.target.value })} />
          </Field>
          <Field label="Analizador (modelo)">
            <input className={inputCls} value={meta.testerModel} onChange={(e) => setMeta({ ...meta, testerModel: e.target.value })} />
          </Field>
        </div>

        {tmplLoading && <p className="text-sm text-slate-400">Cargando plantillas…</p>}

        {template && (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {template.name}
              {template.description && <span className="ml-2 font-normal normal-case text-slate-400">{template.description}</span>}
            </div>
            <table className="w-full text-left text-sm">
              <tbody className="divide-y divide-slate-100">
                {template.checks.map((check, i) => {
                  const v = values[i];
                  const isManual = check.limit == null;
                  const autoOk = !isManual && v !== undefined && v !== "" ? passFor(i) : null;
                  const ok = isManual ? manualPass[i] ?? false : autoOk === null ? false : autoOk;
                  return (
                    <tr key={i} className={v !== undefined && v !== "" && !isManual ? (autoOk ? "bg-emerald-50/50" : "bg-rose-50/50") : ""}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-700">{check.label}</p>
                        <p className="text-xs text-slate-400">{humanize(check.method)}{check.limit != null ? ` · ${check.direction === "min" ? "≥" : "≤"} ${check.limit} ${check.unit ?? ""}` : ` · ${check.unit ?? ""}`}</p>
                      </td>
                      <td className="px-3 py-2 w-40">
                        {isManual ? (
                          <label className="flex items-center gap-2 text-xs text-slate-600">
                            <input type="checkbox" checked={manualPass[i] ?? false} onChange={(e) => setManualPass({ ...manualPass, [i]: e.target.checked })} />
                            Aprobado
                          </label>
                        ) : (
                          <input
                            type="number"
                            step="any"
                            className={inputCls}
                            placeholder={`${check.unit ?? "valor"}`}
                            value={v ?? ""}
                            onChange={(e) => setValues({ ...values, [i]: e.target.value })}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2 w-24">
                        {v !== undefined && v !== "" && !isManual && (
                          <Badge status={ok ? "operativo" : "averiado"}>{ok ? "OK" : "Fuera"}</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button
            onClick={() => run.mutate()}
            disabled={!equipmentId || !templateId || run.isPending || !previewsChecked || (template?.checks.length ?? 0) === 0}
          >
            {run.isPending ? "Registrando…" : `Registrar ${template?.checks.length ?? 0} pruebas`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ImportForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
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
      toast.success(`${res.imported} resultados importados${res.skipped ? `, ${res.skipped} omitidos` : ""}`);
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