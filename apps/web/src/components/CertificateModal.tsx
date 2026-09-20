import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Loader2 } from "lucide-react";
import { jsPDF } from "jspdf";
import type { Certificate } from "@biomed/shared";
import { apiGet, apiUpload } from "../api";
import { useAuth } from "../auth";
import { Button, Field, inputCls, Modal } from "./ui";
import SignaturePad from "./SignaturePad";

interface Props {
  type: "verificacion" | "calibracion";
  refId: number;
  title: string;
  build: (ctx: { signer: string; signatureUrl: string | null }) => jsPDF;
  onClose: () => void;
}

/**
 * Modal de certificado firmado: muestra los certificados ya emitidos
 * y permite firmar + generar un nuevo PDF que se guarda en el servidor.
 */
export default function CertificateModal({ type, refId, title, build, onClose }: Props) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [signer, setSigner] = useState(user?.name ?? "");
  const [sigUrl, setSigUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: certs, isLoading } = useQuery({
    queryKey: ["certificates", type, refId],
    queryFn: () => apiGet<Certificate[]>(`/api/certificates?type=${type}&refId=${refId}`),
  });

  const gen = useMutation({
    mutationFn: async () => {
      if (!signer.trim() || !sigUrl) throw new Error("Firma y nombre obligatorios");
      const doc = build({ signer: signer.trim(), signatureUrl: sigUrl });
      const blob = doc.output("blob");
      const form = new FormData();
      form.append("file", blob, `cert-${type}-${refId}.pdf`);
      form.append("type", type);
      form.append("refId", String(refId));
      form.append("signer", signer.trim());
      return apiUpload<Certificate>("/api/certificates", form);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["certificates", type, refId] });
      setSigUrl(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "No se pudo generar el certificado"),
  });

  return (
    <Modal open onClose={onClose} title={title} wide>
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Se generará un PDF firmado, se guardará en el sistema y quedará registrado en la auditoría.
        </div>

        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 size={14} className="animate-spin" /> Cargando certificados…</p>
        ) : certs && certs.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Certificados emitidos</p>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {certs.map((c) => (
                <li key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <FileText size={14} className="text-emerald-600" />
                    Certificado #{c.id} · <b>{c.signer}</b> · {new Date(c.createdAt).toLocaleString("es-ES")}
                  </span>
                  <a href={c.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">
                    <Download size={12} /> PDF
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Field label="Firmado por (nombre y cargo)">
          <input className={inputCls} value={signer} onChange={(e) => setSigner(e.target.value)} placeholder="Ej.: Luis Técnico — Técnico responsable" />
        </Field>
        <Field label="Firma">
          <SignaturePad onChange={setSigUrl} />
        </Field>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cerrar</Button>
          <Button onClick={() => gen.mutate()} disabled={gen.isPending || !signer.trim() || !sigUrl}>
            {gen.isPending ? "Generando…" : "Generar y guardar certificado"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}