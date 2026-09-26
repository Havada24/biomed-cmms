import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Mail, Printer, Search, Table2 } from "lucide-react";
import type { CertificateBookRow, Paged } from "@biomed/shared";
import { CERTIFICATE_TYPES } from "@biomed/shared";
import { apiGet, apiPost, downloadApiFile } from "../api";
import { Badge, Button, EmptyState, ErrorBlock, Field, fmtDate, inputCls, LoadingBlock, Modal, PageHeader, Pagination } from "../components/ui";
import { useToast } from "../components/Toast";
import { downloadCsv } from "../utils/csv";

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export default function Certificates() {
  const [type, setType] = useState<"" | (typeof CERTIFICATE_TYPES)[number]>("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const { data: book, isLoading, isError, refetch } = useQuery({
    queryKey: ["certs-book", type, q, page],
    queryFn: () =>
      apiGet<Paged<CertificateBookRow>>(
        `/api/certificates/book?page=${page}&pageSize=25${type ? `&type=${type}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`
      ),
  });

  const items = book?.items ?? [];

  const exportCsv = async () => {
    const all = await apiGet<Paged<CertificateBookRow>>(
      `/api/certificates/book?page=1&pageSize=200${type ? `&type=${type}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`
    );
    downloadCsv(
      `libro-certificados-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Referencia", "Tipo", "Equipo / Instrumento", "Firmado por", "Fecha", "Tama\u00f1o (KB)"],
      all.items.map((c) => [
        c.refNo ?? "",
        c.type === "verificacion" ? "Verificaci\u00f3n 62353" : "Calibraci\u00f3n 17025",
        c.entityName ?? "",
        c.signer,
        c.createdAt.slice(0, 10),
        Math.round(c.size / 1024),
      ])
    );
    toast.info(`${all.items.length} certificados exportados a CSV`);
    return all;
  };

  const [csvNote, setCsvNote] = useState<string | null>(null);

  const [emailFor, setEmailFor] = useState<CertificateBookRow | null>(null);
  const [emailTo, setEmailTo] = useState("");
  const [emailMsg, setEmailMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const toast = useToast();

  const sendCert = useMutation({
    mutationFn: (body: { id: number; to: string }) => apiPost(`/api/certificates/${body.id}/email`, { to: body.to }),
    onSuccess: () => {
      setEmailMsg({ ok: true, text: "Certificado enviado por email correctamente." });
      setEmailFor(null);
      toast.success("Certificado enviado por email");
    },
    onError: (e) => { setEmailMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  return (
    <div>
      <PageHeader
        title="Libro de certificados"
        subtitle="Expediente digital de certificados PDF firmados (verificaciones 62353 y calibraciones 17025)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select className="rounded-lg border border-slate-300 px-3 py-2 text-sm" value={type} onChange={(e) => { setType(e.target.value as typeof type); setPage(1); }}>
              <option value="">Todos los tipos</option>
              {CERTIFICATE_TYPES.map((t) => <option key={t} value={t}>{t === "verificacion" ? "Verificación 62353" : "Calibración 17025"}</option>)}
            </select>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                className="w-56 rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                placeholder="Buscar ref., equipo, firmante…"
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
              />
            </div>
            <button
              onClick={async () => {
                const all = await exportCsv();
                setCsvNote(all.total > all.items.length ? `El CSV incluye las primeras ${all.items.length} filas del filtro actual (${all.total} en total).` : null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
              title="Exportar el filtro actual a CSV (hasta 200 filas)"
            >
              <Table2 size={14} /> Exportar CSV
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
              title="Imprimir la página actual del libro"
            >
              <Printer size={14} /> Imprimir
            </button>
          </div>
        }
      />

      {csvNote && <p className="mb-2 text-xs text-amber-600">{csvNote}</p>}

      {isError ? (
        <ErrorBlock message="No se pudo cargar el libro de certificados" onRetry={() => refetch()} />
      ) : isLoading ? (
        <LoadingBlock rows={4} />
      ) : items.length === 0 ? (
        <EmptyState message="Aún no hay certificados. Genera uno desde Verificaciones o Calibración." />
      ) : (
        <div id="print-area" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm print:rounded-none print:border-0 print:shadow-none">
          <div className="hidden print:block print:border-b-2 print:border-slate-800 print:pb-3 print:pt-2">
            <p className="text-sm font-bold text-slate-900">Libro de certificados</p>
            <p className="text-xs text-slate-500">Biomed CMMS · UNE-EN 62353 · RD 1616/2009 · ISO 9001 · generado el {new Date().toLocaleDateString("es-ES")}</p>
          </div>
          <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Referencia</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Equipo / Instrumento</th>
                <th className="px-4 py-3">Firmado por</th>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3 text-right">Descargar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{c.refNo ?? "—"}</td>
                  <td className="px-4 py-3">
                    <Badge status={c.type === "verificacion" ? "operativo" : "proximo"}>
                      {c.type === "verificacion" ? "Verificación" : "Calibración"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{c.entityName ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-600">{c.signer}</td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(c.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => { setEmailFor(c); setEmailTo(""); setEmailMsg(null); }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                        title="Enviar el certificado por email (requiere SMTP configurado)"
                      >
                        <Mail size={13} /> Email
                      </button>
                      <button
                        onClick={() => downloadApiFile(c.url, `${c.refNo ?? "certificado"}.pdf`)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-50"
                      >
                        <Download size={13} /> PDF · {fmtSize(c.size)}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {book && <Pagination page={book.page} total={book.total} pageSize={book.pageSize} onChange={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }} />}
        </div>
      )}

      {emailFor && (
        <Modal open onClose={() => setEmailFor(null)} title={`Enviar certificado por email${emailFor.refNo ? ` · ${emailFor.refNo}` : ""}`}>
          <form
            onSubmit={(e) => { e.preventDefault(); if (emailFor && emailTo.trim()) sendCert.mutate({ id: emailFor.id, to: emailTo.trim() }); }}
            className="space-y-4"
          >
            <p className="text-xs text-slate-500">
              Se enviará el PDF del certificado a la dirección indicada. Requiere SMTP configurado en Configuración.
            </p>
            <Field label="Destinatario" required>
              <input className={inputCls} type="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="responsable@hospital.es" autoFocus />
            </Field>
            {emailMsg && (
              <p className={`rounded-lg px-3 py-2 text-xs ${emailMsg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                {emailMsg.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEmailFor(null)}>Cancelar</Button>
              <Button type="submit" disabled={sendCert.isPending || !emailTo.trim()}>
                <Mail size={14} /> {sendCert.isPending ? "Enviando…" : "Enviar"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}