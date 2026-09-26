import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CalendarClock, FileText, Plus } from "lucide-react";
import type { CalibrationEvent, CalibrationInstrument } from "@biomed/shared";
import { apiGet, apiPost, apiPut } from "../api";
import { useAuth } from "../auth";
import {
  Badge, Button, Card, EmptyState, Field, fmtDate, humanize, inputCls, Modal, PageHeader, Pagination,
} from "../components/ui";
import { useToast } from "../components/Toast";
import CertificateModal from "../components/CertificateModal";

type InstWithState = CalibrationInstrument & { state: "al_dia" | "proximo" | "vencido" };
const iconByState = { al_dia: "🟢", proximo: "🟡", vencido: "🔴" };
const CALIBRATION_PAGE = 6;

interface EventsResponse {
  instrument: CalibrationInstrument;
  events: CalibrationEvent[];
  state: string;
}

export default function Calibration() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canEdit = hasRole("admin", "tecnico");
  const [createOpen, setCreateOpen] = useState(false);
  const [registerInst, setRegisterInst] = useState<InstWithState | null>(null);
  const [eventsInst, setEventsInst] = useState<CalibrationInstrument | null>(null);
  const [certFor, setCertFor] = useState<{ instrument: CalibrationInstrument; event: CalibrationEvent } | null>(null);
  const [page, setPage] = useState(1);

  const { data: instruments, isLoading } = useQuery({
    queryKey: ["calibration"],
    queryFn: () => apiGet<InstWithState[]>("/api/calibration"),
  });
  const { data: eventsData } = useQuery({
    queryKey: ["calibration", eventsInst?.id, "events"],
    queryFn: () => apiGet<EventsResponse>(`/api/calibration/${eventsInst!.id}/events`),
    enabled: Boolean(eventsInst),
  });

  const create = useMutation({
    mutationFn: (body: unknown) => apiPost("/api/calibration", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["calibration"] });
      toast.success("Instrumento de calibración registrado");
      setCreateOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo registrar el instrumento"),
  });

  return (
    <div>
      <PageHeader
        title="Calibración de instrumentos (ISO/IEC 17025)"
        subtitle="Analizadores y patrones del servicio de electromedicina — trazabilidad metrológica y alertas de vencimiento."
        actions={canEdit && (
          <Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Nuevo instrumento</Button>
        )}
      />

      {isLoading ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando…</p>
      ) : !instruments || instruments.length === 0 ? (
        <EmptyState
          message="Sin instrumentos de calibración registrados."
          action={canEdit && <Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Nuevo instrumento</Button>}
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
          {(instruments ?? []).slice((Math.min(page, Math.max(1, Math.ceil((instruments?.length ?? 0) / CALIBRATION_PAGE))) - 1) * CALIBRATION_PAGE, Math.min(page, Math.max(1, Math.ceil((instruments?.length ?? 0) / CALIBRATION_PAGE))) * CALIBRATION_PAGE).map((inst) => (
            <Card
              key={inst.id}
              className="flex flex-col"
              title={
                <span className="flex items-center gap-2">
                  <span>{iconByState[inst.state]}</span>
                  {inst.name}
                </span>
              }
              actions={<Badge status={inst.state}>{humanize(inst.state)}</Badge>}
            >
              <div className="space-y-3 text-sm">
                <p className="text-slate-600">
                  <b className="text-slate-700">{inst.brand} {inst.model}</b>
                  <span className="ml-2 font-mono text-xs text-slate-400">Serie {inst.serial}</span>
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
                  <span>Categoría: <b className="text-slate-700">{inst.category}</b></span>
                  <span>Ubicación: <b className="text-slate-700">{inst.location}</b></span>
                  <span>Periodicidad: <b className="text-slate-700">{inst.intervalDays} días</b></span>
                  <span>Última: <b className="text-slate-700">{fmtDate(inst.lastCalibrated)}</b></span>
                </div>
                <div className="flex items-center gap-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <span className="flex items-center gap-1">
                    <CalendarClock size={13} /> Próxima calibración:{" "}
                    <b className="text-slate-800">{fmtDate(inst.nextDue)}</b>
                  </span>
                  {inst.accredited && (
                    <span className="flex items-center gap-1 text-emerald-700">
                      <Award size={13} /> Laboratorio ENAC: {inst.certLab}
                    </span>
                  )}
                </div>
                {inst.certificateNo && (
                  <p className="font-mono text-xs text-slate-500">Cert.: {inst.certificateNo}</p>
                )}
                {canEdit && (
                  <div className="flex gap-2">
                    <Button variant="secondary" className="flex-1 justify-center" onClick={() => setRegisterInst(inst)}>
                      Registrar calibración
                    </Button>
                    <Button variant="ghost" className="flex-1 justify-center" onClick={() => setEventsInst(inst)}>
                      Historial
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
          <Pagination page={Math.min(page, Math.max(1, Math.ceil((instruments?.length ?? 0) / CALIBRATION_PAGE)))} total={instruments?.length ?? 0} pageSize={CALIBRATION_PAGE} onChange={setPage} />
        </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo instrumento de calibración">
        <CreateInstrument onDone={(body) => create.mutate(body)} />
      </Modal>

      <Modal open={Boolean(registerInst)} onClose={() => setRegisterInst(null)} title={`Registrar calibración — ${registerInst?.name ?? ""}`}>
        {registerInst && (
          <RegisterForm
            instrument={registerInst}
            onDone={() => {
              setRegisterInst(null);
              qc.invalidateQueries({ queryKey: ["calibration"] });
            }}
          />
        )}
      </Modal>

      <Modal open={Boolean(eventsInst)} onClose={() => setEventsInst(null)} title={`Historial — ${eventsInst?.name ?? ""}`} wide>
        {!eventsData ? (
          <p className="text-sm text-slate-400">Cargando…</p>
        ) : eventsData.events.length === 0 ? (
          <EmptyState message="Sin eventos de calibración registrados." />
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Certificado</th>
                <th className="px-3 py-2">Laboratorio</th>
                <th className="px-3 py-2">Vence</th>
                <th className="px-3 py-2">Resultado</th>
                {canEdit && <th className="px-3 py-2 text-right">Certificado PDF</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {eventsData.events.map((e) => (
                <tr key={e.id}>
                  <td className="px-3 py-2">{fmtDate(e.calibratedAt)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{e.certificateNo}</td>
                  <td className="px-3 py-2">
                    {e.labName}
                    {e.accredited && <span className="ml-1 text-xs text-emerald-600">(ENAC{e.accreditationNo ? ` ${e.accreditationNo}` : ""})</span>}
                    {(e.uncertainty || e.traceability) && (
                      <p className="text-[11px] text-slate-400">
                        {e.uncertainty ? `Incertidumbre ${e.uncertainty}` : ""}
                        {e.uncertainty && e.traceability ? " · " : ""}
                        {e.traceability || ""}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2">{fmtDate(e.dueDate)}</td>
                  <td className="px-3 py-2">
                    <Badge status={e.result === "ok" ? "operativo" : "averiado"}>
                      {e.result === "ok" ? "Conforme" : "No conforme"}
                    </Badge>
                  </td>
                  {canEdit && (
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => setCertFor({ instrument: eventsInst!, event: e })}
                        className="rounded-lg border border-emerald-300 px-2 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-50"
                      >
                        <FileText size={13} className="mr-1 inline" /> Certificado
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Modal>

      {certFor && (
        <CertificateModal
          type="calibracion"
          refId={certFor.event.id}
          title={`Certificado de calibración — ${certFor.instrument.name}`}
          build={({ signer, signatureUrl, center }) =>
            import("../utils/pdf").then((m) =>
              m.calibrationCertificate({ instrument: certFor!.instrument, event: certFor!.event, signer, signatureUrl, center })
            )
          }
          onClose={() => setCertFor(null)}
        />
      )}
    </div>
  );
}

function CreateInstrument({ onDone }: { onDone: (body: unknown) => void }) {
  const [f, setF] = useState({
    name: "", brand: "", model: "", serial: "", category: "", location: "",
    intervalDays: 365, accredited: false, notes: "",
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onDone({ ...f, notes: f.notes || null });
      }}
      className="grid grid-cols-2 gap-4"
    >
      <Field label="Nombre" required><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Categoría" required><input className={inputCls} placeholder="Seguridad eléctrica…" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
      <Field label="Marca" required><input className={inputCls} value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} /></Field>
      <Field label="Modelo" required><input className={inputCls} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></Field>
      <Field label="Nº serie" required><input className={inputCls} value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} /></Field>
      <Field label="Ubicación" required><input className={inputCls} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
      <Field label="Periodicidad (días)" required>
        <input type="number" min={1} className={inputCls} value={f.intervalDays} onChange={(e) => setF({ ...f, intervalDays: Number(e.target.value) })} />
      </Field>
      <label className="flex items-center gap-2 text-sm text-slate-600 pt-5">
        <input type="checkbox" checked={f.accredited} onChange={(e) => setF({ ...f, accredited: e.target.checked })} />
        Calibrado por laboratorio ENAC
      </label>
      {f.accredited && (
        <Field label="Notas"><input className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      )}
      <div className="col-span-2 flex justify-end"><Button type="submit" disabled={!f.name || !f.brand || !f.model || !f.serial}>Registrar</Button></div>
    </form>
  );
}

function RegisterForm({ instrument, onDone }: { instrument: InstWithState; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    calibratedAt: new Date().toISOString().slice(0, 10),
    certificateNo: `CERT-${new Date().getFullYear()}-`,
    result: "ok" as "ok" | "no_ok",
    accredited: instrument.accredited,
    labName: instrument.certLab ?? "",
    accreditationNo: "",
    uncertainty: "",
    traceability: "",
    notes: "",
    operator: "",
  });
  const mut = useMutation({
    mutationFn: () =>
      apiPost("/api/calibration/register", {
        ...f,
        instrumentId: instrument.id,
        calibratedAt: new Date(f.calibratedAt).toISOString(),
        accreditationNo: f.accreditationNo.trim() || null,
        uncertainty: f.uncertainty.trim() || null,
        traceability: f.traceability.trim() || null,
        notes: f.notes || null,
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["calibration"] }); toast.success("Calibración registrada: vencimiento actualizado"); onDone(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo registrar la calibración"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(); }} className="space-y-4">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        {instrument.brand} {instrument.model} · Serie {instrument.serial} · periodicidad {instrument.intervalDays} días
      </p>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Fecha de calibración" required>
          <input type="date" className={inputCls} value={f.calibratedAt} onChange={(e) => setF({ ...f, calibratedAt: e.target.value })} />
        </Field>
        <Field label="Nº certificado" required>
          <input className={inputCls} value={f.certificateNo} onChange={(e) => setF({ ...f, certificateNo: e.target.value })} />
        </Field>
        <Field label="Laboratorio" required>
          <input className={inputCls} value={f.labName} onChange={(e) => setF({ ...f, labName: e.target.value })} />
        </Field>
        <Field label="Técnico responsable" required>
          <input className={inputCls} value={f.operator} onChange={(e) => setF({ ...f, operator: e.target.value })} />
        </Field>
        <Field label="Resultado" required>
          <select className={inputCls} value={f.result} onChange={(e) => setF({ ...f, result: e.target.value as "ok" | "no_ok" })}>
            <option value="ok">Conforme</option>
            <option value="no_ok">No conforme</option>
          </select>
        </Field>
        <label className="flex items-center gap-2 pt-5 text-sm text-slate-600">
          <input type="checkbox" checked={f.accredited} onChange={(e) => setF({ ...f, accredited: e.target.checked })} />
          Laboratorio acreditado ENAC
        </label>
        {f.accredited && (
          <Field label="Nº acreditación (ENAC)">
            <input className={inputCls} placeholder="Ej. 1234/LE2345" value={f.accreditationNo} onChange={(e) => setF({ ...f, accreditationNo: e.target.value })} />
          </Field>
        )}
      </div>
      <Field label="Incertidumbre de medida">
        <input className={inputCls} placeholder="Ej. ±0,5 °C" value={f.uncertainty} onChange={(e) => setF({ ...f, uncertainty: e.target.value })} />
      </Field>
      <Field label="Trazabilidad metrológica">
        <input className={inputCls} placeholder="Patrones de referencia y cadena de calibración (ISO/IEC 17025)" value={f.traceability} onChange={(e) => setF({ ...f, traceability: e.target.value })} />
      </Field>
      <Field label="Notas"><input className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={mut.isPending || f.certificateNo.length < 3 || f.labName.length < 2}>
          Registrar calibración y actualizar vencimiento
        </Button>
      </div>
    </form>
  );
}