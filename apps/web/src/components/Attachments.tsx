import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import type { Attachment, AttachmentEntityType } from "@biomed/shared";
import { apiDelete, apiGet, apiUpload, downloadApiFile } from "../api";
import { useAuthFileUrl } from "../hooks/useAuthFileUrl";
import { Button, fmtDate, humanize } from "./ui";
import { useToast } from "./Toast";

function fileSizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentIcon({ mime }: { mime: string }) {
  if (mime.startsWith("image/")) return <ImageIcon size={20} className="text-blue-500" />;
  if (mime === "application/pdf") return <FileText size={20} className="text-rose-500" />;
  return <Paperclip size={20} className="text-slate-400" />;
}

export default function Attachments({ entityType, entityId }: { entityType: AttachmentEntityType; entityId: number }) {
  const qc = useQueryClient();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const { data: list } = useQuery({
    queryKey: ["attachments", entityType, entityId],
    queryFn: () => apiGet<Attachment[]>(`/api/attachments?entityType=${entityType}&entityId=${entityId}`),
  });

  const del = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/attachments/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["attachments", entityType, entityId] });
      toast.success("Adjunto eliminado");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo eliminar el adjunto"),
  });

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError("");
    setUploading(true);
    let ok = 0;
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append("entityType", entityType);
        form.append("entityId", String(entityId));
        form.append("file", file);
        try {
          await apiUpload<Attachment>("/api/attachments", form);
          ok++;
        } catch (e) {
          setError((e as Error).message);
        }
      }
    } finally {
      setUploading(false);
      qc.invalidateQueries({ queryKey: ["attachments", entityType, entityId] });
      if (ok > 0) toast.success(ok === 1 ? "Adjunto subido" : `${ok} adjuntos subidos`);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="secondary" onClick={() => inputRef.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
          {uploading ? "Subiendo…" : "Subir fotos / documentos"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <span className="text-xs text-slate-400">JPG/PNG/PDF hasta 10 MB · evidencia de campo y certificados</span>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}

      {!list || list.length === 0 ? (
        <p className="text-xs text-slate-400">Sin adjuntos todavía.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {list.map((a) => (
            <AttachmentCard key={a.id} a={a} onDelete={del.mutate} />
          ))}
        </div>
      )}
    </div>
  );
}

function AttachmentCard({ a, onDelete }: { a: Attachment; onDelete: (id: number) => void }) {
  const url = useAuthFileUrl(a.url);
  return (
    <div className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
      {a.mime.startsWith("image/") ? (
        <button
          type="button"
          onClick={() => url && window.open(url, "_blank")}
          className="block w-full"
          disabled={!url}
        >
          {url && <img src={url} alt={a.filename} className="h-28 w-full object-cover" />}
          {!url && <div className="h-28 w-full animate-pulse bg-slate-200" />}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => downloadApiFile(a.url, a.filename).catch(() => undefined)}
          className="flex h-28 w-full flex-col items-center justify-center gap-1 p-3 hover:bg-slate-100"
        >
          <AttachmentIcon mime={a.mime} />
          <p className="line-clamp-2 text-center text-[11px] text-slate-600">{a.filename}</p>
        </button>
      )}
      <div className="px-2 py-1.5">
        <p className="truncate text-[11px] font-medium text-slate-600" title={a.filename}>{a.filename}</p>
        <p className="text-[10px] text-slate-400">{humanize(a.mime.split("/")[0] ?? a.mime)} · {fileSizeLabel(a.size)} · {fmtDate(a.createdAt)}</p>
        <p className="text-[10px] text-slate-400">{a.uploadedBy}</p>
      </div>
      <button
        onClick={() => onDelete(a.id)}
        className="absolute right-1.5 top-1.5 rounded-lg bg-white/90 p-1.5 text-slate-500 opacity-0 shadow transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600"
        title="Eliminar"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}