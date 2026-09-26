import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Plus } from "lucide-react";
import type { PublicSettings, WorkOrder, WorkOrderDetail, WoChecklistItem } from "@biomed/shared";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Button, Field, inputCls, Modal } from "./ui";
import { useToast } from "./Toast";
import SignaturePad from "./SignaturePad";

const MIN_STROKES = 2;

interface Props {
  wo: WorkOrder;
  onClose: () => void;
}

/**
 * Cierre de OT con checklist (pasos del PM/inspección) y firma digital.
 * Requiere resolución + firma; el checklist se guarda paso a paso.
 */
export default function CompleteWoModal({ wo, onClose }: Props) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [checks, setChecks] = useState<WoChecklistItem[]>([]);
  const [newCheck, setNewCheck] = useState("");
  const [resolution, setResolution] = useState(wo.resolution ?? "");
  const [hours, setHours] = useState(wo.hours != null ? String(wo.hours) : "");
  const [cost, setCost] = useState(wo.cost != null ? String(wo.cost) : "");
  const [signer, setSigner] = useState(user?.name ?? "");
  const [sigUrl, setSigUrl] = useState<string | null>(null);
  const [strokes, setStrokes] = useState(0);
  const [warning, setWarning] = useState<string | null>(null);

  const { data: detail } = useQuery({
    queryKey: ["work-order", wo.id],
    queryFn: () => apiGet<WorkOrderDetail>(`/api/work-orders/${wo.id}`),
  });

  const { data: settings } = useQuery({
    queryKey: ["settings-public"],
    queryFn: () => apiGet<PublicSettings>("/api/settings/public"),
  });

  useEffect(() => {
    if (detail) setChecks(detail.checklist);
  }, [detail]);

  const addCheck = useMutation({
    mutationFn: (label: string) => apiPost<WoChecklistItem>(`/api/work-orders/${wo.id}/checks`, { label }),
    onSuccess: (item) => {
      setChecks((c) => [...c, item]);
      setNewCheck("");
      qc.invalidateQueries({ queryKey: ["work-order", wo.id] });
    },
  });

  const complete = useMutation({
    mutationFn: () =>
      apiPost(`/api/work-orders/${wo.id}/complete`, {
        resolution,
        hours: hours === "" ? undefined : Number(hours),
        cost: cost === "" ? undefined : Number(cost),
        signedBy: signer.trim(),
        signatureUrl: sigUrl,
        checks: checks.map((c) => ({ id: c.id, done: c.done, note: c.note })),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["work-orders"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["alerts"] });
      qc.invalidateQueries({ queryKey: ["equipment"] });
      toast.success(`OT #${wo.id} cerrada y firmada`);
      onClose();
    },
    onError: (e) => { setWarning(e instanceof Error ? e.message : "No se pudo cerrar la OT"); toast.error(e instanceof Error ? e.message : "No se pudo cerrar la OT"); },
  });

  const pending = checks.filter((c) => !c.done).length;
  const checklistObligatorio = !!settings?.requerirChecklistCierre;
  const firmaValida = !!sigUrl && strokes >= MIN_STROKES;
  const bloqueadoChecklist = checklistObligatorio && pending > 0;

  return (
    <Modal open onClose={onClose} title={`Cerrar OT #${wo.id} — ${wo.equipmentName}`} wide>
      <div className="space-y-4">
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{wo.description}</p>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Checklist de comprobaciones</span>
            <span className={pending > 0 ? "text-amber-600" : "text-emerald-600"}>
              {checks.length - pending}/{checks.length} completados
            </span>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {checks.length === 0 && (
              <li className="px-3 py-2 text-xs text-slate-400">Esta OT no tiene pasos definidos. Añade comprobaciones o cierra directamente.</li>
            )}
            {checks.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => setChecks((prev) => prev.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)))}
                  className={c.done ? "text-emerald-600" : "text-slate-400 hover:text-slate-600"}
                  title={c.done ? "Marcar pendiente" : "Marcar completado"}
                >
                  {c.done ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                </button>
                <span className={c.done ? "text-slate-400 line-through" : "text-slate-700"}>{c.label}</span>
                {c.note && <span className="ml-auto text-xs text-slate-400">— {c.note}</span>}
              </li>
            ))}
          </ul>
          <div className="mt-1.5 flex gap-2">
            <input
              className={inputCls}
              placeholder="Nuevo paso (opcional)…"
              value={newCheck}
              onChange={(e) => setNewCheck(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newCheck.trim()) {
                  e.preventDefault();
                  addCheck.mutate(newCheck.trim());
                }
              }}
            />
            <Button variant="secondary" onClick={() => newCheck.trim() && addCheck.mutate(newCheck.trim())} disabled={!newCheck.trim()}>
              <Plus size={15} /> Añadir
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Resolución / actuación realizada" required>
            <textarea className={inputCls} rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Qué se hizo y resultado…" />
          </Field>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Horas">
                <input type="number" step="0.5" min={0} className={inputCls} value={hours} onChange={(e) => setHours(e.target.value)} />
              </Field>
              <Field label="Coste (RD$)">
                <input type="number" step="0.01" min={0} className={inputCls} value={cost} onChange={(e) => setCost(e.target.value)} />
              </Field>
            </div>
            <Field label="Firmado por">
              <input className={inputCls} value={signer} onChange={(e) => setSigner(e.target.value)} placeholder="Nombre y cargo del técnico" />
            </Field>
          </div>
        </div>

        <Field label="Firma digital">
          <SignaturePad
            onChange={({ dataUrl, strokes: s }) => {
              setSigUrl(dataUrl);
              setStrokes(s);
            }}
          />
        </Field>

        {pending > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
            Aún hay {pending} paso(s) sin marcar.
            {checklistObligatorio
              ? " El centro exige completarlos antes de cerrar la OT."
              : " Si se cierra, quedarán pendientes en el registro."}
          </p>
        )}
        {warning && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{warning}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button
            onClick={() => complete.mutate()}
            disabled={complete.isPending || !resolution.trim() || !signer.trim() || !firmaValida || bloqueadoChecklist}
            className="!bg-emerald-600 hover:!bg-emerald-700"
          >
            {complete.isPending ? "Cerrando…" : "Firmar y cerrar OT"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}