import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText } from "lucide-react";
import type { PublicSettings, WorkOrder } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Button, Field, fmtMoney, inputCls, Modal } from "./ui";
import { useToast } from "./Toast";
import SignaturePad from "./SignaturePad";

const MIN_STROKES = 2;

interface Props {
  wos: WorkOrder[]; // OTs seleccionadas (para mostrar el detalle)
  onClose: () => void;
}

/**
 * Cierre en lote de OTs de una misma visita: una única firma digital y una
 * resolución/horas/coste comunes. El servidor valida el checklist obligatorio
 * (si el centro lo exige) y devuelve los errores por OT.
 */
export default function BatchCompleteModal({ wos, onClose }: Props) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [resolution, setResolution] = useState("");
  const [hours, setHours] = useState("");
  const [cost, setCost] = useState("");
  const [signer, setSigner] = useState(user?.name ?? "");
  const [sigUrl, setSigUrl] = useState<string | null>(null);
  const [strokes, setStrokes] = useState(0);
  const [warning, setWarning] = useState<string | null>(null);
  const [done, setDone] = useState<{ fecha: string; tecnico: string } | null>(null);

  const { data: settings } = useQuery({
    queryKey: ["settings-public"],
    queryFn: () => apiGet<PublicSettings>("/api/settings/public"),
  });

  const ids = wos.map((w) => w.id);

  const complete = useMutation<{ ok: boolean; completadas: number[]; errores: Array<{ id: number; error: string }> }, Error, void>({
    mutationFn: () =>
      apiPost("/api/work-orders/batch-complete", {
        ids,
        resolution,
        hours: hours === "" ? undefined : Number(hours),
        cost: cost === "" ? undefined : Number(cost),
        signedBy: signer.trim(),
        signatureUrl: sigUrl,
      }),
    onSuccess: (res) => {
      if (res.errores.length > 0) {
        setWarning(
          `Cerradas ${res.completadas.length} de ${ids.length}. Sin cerrar: ${res.errores.map((e) => `#${e.id} (${e.error})`).join(", ")}`
        );
        qc.invalidateQueries({ queryKey: ["work-orders"] });
        toast.error(`Se cerraron ${res.completadas.length} de ${ids.length} OTs`);
        return;
      }
      qc.invalidateQueries({ queryKey: ["work-orders"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["alerts"] });
      qc.invalidateQueries({ queryKey: ["equipment"] });
      toast.success(`${ids.length} OTs cerradas en lote`);
      setDone({ fecha: new Date().toISOString().slice(0, 10), tecnico: signer.trim() });
    },
    onError: (e) => { setWarning(e instanceof Error ? e.message : "No se pudo cerrar el lote"); toast.error(e instanceof Error ? e.message : "No se pudo cerrar el lote"); },
  });

  const firmaValida = !!sigUrl && strokes >= MIN_STROKES;
  const costeTotal = cost === "" ? 0 : Number(cost);

  return (
    <Modal open onClose={onClose} title={`Cerrar ${ids.length} OTs en lote (una firma)`} wide>
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">OTs seleccionadas</p>
          <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {wos.map((w) => (
              <li key={w.id} className="flex items-center justify-between px-3 py-1.5 text-sm">
                <span className="font-medium text-slate-700">#{w.id} {w.equipmentName}</span>
                <span className="text-xs text-slate-400">{w.type}</span>
              </li>
            ))}
          </ul>
        </div>

        {settings?.requerirChecklistCierre && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
            El centro exige checklist completo. Las OTs con pasos pendientes se rechazarán y se indicarán al final.
          </p>
        )}

        <Field label="Resolución / actuación realizada (común)" required>
          <textarea className={inputCls} rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Actuación de la visita: qué se hizo y resultado (se aplica a todas las OTs)…" />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Horas totales">
            <input type="number" step="0.5" min={0} className={inputCls} value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
          <Field label="Coste total (RD$)">
            <input type="number" step="0.01" min={0} className={inputCls} value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <Field label="Firmado por" required>
            <input className={inputCls} value={signer} onChange={(e) => setSigner(e.target.value)} placeholder="Nombre y cargo del técnico" />
          </Field>
          <div className="flex items-end pb-1 text-xs text-slate-400">
            {cost !== "" && `≈ ${fmtMoney(costeTotal)} en ${ids.length} OTs`}
          </div>
        </div>

        <Field label="Firma digital (una para todo el lote)">
          <SignaturePad
            onChange={({ dataUrl, strokes: s }) => {
              setSigUrl(dataUrl);
              setStrokes(s);
            }}
          />
        </Field>

        {warning && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{warning}</p>}

        {done && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
            <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
              <CheckCircle2 size={15} /> {ids.length} OTs cerradas y firmadas correctamente.
            </p>
            <p className="mt-1 text-xs text-emerald-600">
              Genera ahora el documento de auditoría de la visita (firmas, repuestos y coste).
            </p>
            <div className="mt-3 flex gap-2">
              <Link
                to={`/informe-visita?fecha=${done.fecha}${done.tecnico ? `&tecnico=${encodeURIComponent(done.tecnico)}` : ""}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-700"
              >
                <FileText size={14} /> Ver informe de la visita
              </Link>
              <Button variant="secondary" onClick={onClose}>Cerrar</Button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <p className="text-xs text-slate-400">
            Cada OT se cierra con su propio hash de firma (SHA-256) y queda en el registro de auditoría.
          </p>
          {!done && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>Cancelar</Button>
              <Button
                onClick={() => complete.mutate()}
                disabled={complete.isPending || !resolution.trim() || !signer.trim() || !firmaValida}
                className="!bg-emerald-600 hover:!bg-emerald-700"
              >
                <CheckCircle2 size={15} /> {complete.isPending ? "Cerrando…" : `Firmar y cerrar ${ids.length} OTs`}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}