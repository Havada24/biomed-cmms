import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, ClipboardCopy, Database, ImagePlus, Link2, Mail, Paperclip, Plus, Save, Send, Trash2, XCircle } from "lucide-react";
import type { CenterSettings, Notification, ShareLink, SmtpSettings } from "@biomed/shared";
import { defaultCenterSettings, defaultSmtpSettings } from "@biomed/shared";
import { apiGet, apiPost, apiPut } from "../api";
import { Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader } from "../components/ui";
import { useToast } from "../components/Toast";

type SettingsResponse = {
  smtp: SmtpSettings;
  center: CenterSettings;
  flags: { requerirChecklistCierre: boolean };
  backup?: { lastAutomatic: string | null };
};

const EMPTY_SMTP = (): SmtpSettings => ({ ...defaultSmtpSettings });

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export default function Settings() {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<SmtpSettings | null>(null);
  const [centerForm, setCenterForm] = useState<CenterSettings | null>(null);
  const [testTo, setTestTo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [centerMsg, setCenterMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiGet<SettingsResponse>("/api/settings"),
  });
  const { data: notifications } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => apiGet<Notification[]>("/api/notifications"),
    refetchInterval: 30_000,
  });

  const save = useMutation<SettingsResponse, Error, SmtpSettings>({
    mutationFn: (body: SmtpSettings) => apiPut<SettingsResponse>("/api/settings", { smtp: body }),
    onSuccess: (d) => {
      setForm(d.smtp);
      setMsg({ ok: true, text: "Configuración SMTP guardada." });
      qc.invalidateQueries({ queryKey: ["settings"] });
      toast.success("Configuración SMTP guardada");
    },
    onError: (e) => { setMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  const saveCenter = useMutation<SettingsResponse, Error, CenterSettings>({
    mutationFn: (body: CenterSettings) => apiPut<SettingsResponse>("/api/settings", { center: body }),
    onSuccess: (d) => {
      setCenterForm(d.center);
      setCenterMsg({ ok: true, text: "Datos del centro sanitario guardados." });
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["settings-public"] });
      toast.success("Datos del centro guardados");
    },
    onError: (e) => { setCenterMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  const toggleFlag = useMutation({
    mutationFn: (value: boolean) => apiPut<SettingsResponse>("/api/settings", { requerirChecklistCierre: value }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["settings"] });
      toast.success("Preferencia de checklist actualizada");
    },
    onError: (e) => { setCenterMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  const backup = useMutation<{ ok: boolean; path: string; size: number }, Error, void>({
    mutationFn: () => apiPost<{ ok: boolean; path: string; size: number }>("/api/admin/backup"),
    onSuccess: (res) => {
      setBackupMsg({ ok: true, text: `✅ Copia creada: ${res.path.split("/").pop()} (${fmtSize(res.size)}).` });
      toast.success(`Copia de seguridad creada (${fmtSize(res.size)})`);
    },
    onError: (e) => { setBackupMsg({ ok: false, text: `Error en el backup: ${(e as Error).message}` }); toast.error(`Error en el backup: ${(e as Error).message}`); },
  });

  const test = useMutation({
    mutationFn: (to: string) => apiPost<{ message: string }>("/api/settings/test", { to }),
    onSuccess: (d) => { setMsg({ ok: true, text: d.message }); toast.success(d.message); },
    onError: (e) => { setMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  const f = form ?? settings?.smtp ?? EMPTY_SMTP();
  const set = (k: keyof SmtpSettings, v: string | number | boolean) => setForm({ ...f, [k]: v });
  const cf = centerForm ?? settings?.center ?? { ...defaultCenterSettings };
  const setC = (k: keyof CenterSettings, v: string) => setCenterForm({ ...cf, [k]: v });

  /** Lee el logo como data-URI (imagen embebida), limitado a 500 KB y solo imágenes. */
  const onLogoFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("El logo debe ser una imagen (PNG, JPG, SVG…)");
      return;
    }
    if (file.size > 500 * 1024) {
      toast.error("El logo no puede superar 500 KB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setC("logo", String(reader.result ?? ""));
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <PageHeader title="Configuración" subtitle="Centro sanitario, correo (SMTP), copias de seguridad y registro de notificaciones." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Centro sanitario" actions={<Building2 size={15} className="text-slate-300" />}>
          <p className="mb-4 text-xs text-slate-500">
            Estos datos aparecen en la cabecera de certificados e informes PDF. El nº de registro y el responsable técnico se usan en la
            referencia normativa (RD 1616/2009 · UNE-EN 62353).
          </p>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Nombre del centro*">
                <input className={inputCls} value={cf.hospitalName} onChange={(e) => setC("hospitalName", e.target.value)} placeholder="Hospital General Universitario" />
              </Field>
              <Field label="Subnombre / servicio">
                <input className={inputCls} value={cf.hospitalSubtitle} onChange={(e) => setC("hospitalSubtitle", e.target.value)} placeholder="Departamento de Ingeniería Biomédica" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Nº de registro sanitario">
                <input className={inputCls} value={cf.regNumber} onChange={(e) => setC("regNumber", e.target.value)} placeholder="RS-CM-2026-XXXXX" />
              </Field>
              <Field label="Responsable técnico">
                <input className={inputCls} value={cf.techManager} onChange={(e) => setC("techManager", e.target.value)} placeholder="Ing. Jefe de Servicio" />
              </Field>
            </div>
            <div className="flex items-center gap-4">
              {cf.logo ? (
                <img src={cf.logo} alt="Logo del centro" className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5" />
              ) : (
                <div className="grid h-14 w-14 shrink-0 place-items-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-300">
                  <ImagePlus size={20} />
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
                  <ImagePlus size={14} /> Subir logo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onLogoFile(file);
                      e.target.value = "";
                    }}
                  />
                </label>
                {cf.logo && (
                  <button
                    type="button"
                    onClick={() => setC("logo", "")}
                    className="inline-flex w-fit items-center gap-1 text-xs text-rose-600 hover:underline"
                  >
                    <Trash2 size={12} /> Quitar logo
                  </button>
                )}
                <p className="text-[11px] text-slate-400">PNG, JPG o SVG · máx. 500 KB. Se mostrará en la barra lateral.</p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                className="h-4 w-4 accent-blue-600"
                checked={settings?.flags.requerirChecklistCierre ?? false}
                onChange={(e) => toggleFlag.mutate(e.target.checked)}
              />
              Requerir checklist <b>completo y firmado</b> al cerrar órdenes de trabajo
            </label>
            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              {centerMsg && (
                <p className={`text-xs ${centerMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>{centerMsg.text}</p>
              )}
              <Button onClick={() => saveCenter.mutate(cf)}><Save size={15} /> Guardar centro</Button>
            </div>
          </div>
        </Card>

        <Card title="Servidor SMTP (notificaciones por email)">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Host">
                <input className={inputCls} value={f.host} onChange={(e) => set("host", e.target.value)} placeholder="smtp.hospital.local" />
              </Field>
              <Field label="Puerto">
                <input className={inputCls} type="number" value={f.port} onChange={(e) => set("port", Number(e.target.value))} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Usuario">
                <input className={inputCls} value={f.user} onChange={(e) => set("user", e.target.value)} placeholder="biomed@hospital.es" />
              </Field>
              <Field label="Contraseña">
                <input className={inputCls} type="password" value={f.pass} onChange={(e) => set("pass", e.target.value)} placeholder="••••••••" />
              </Field>
            </div>
            <Field label="Dirección 'De'">
              <input className={inputCls} type="email" value={f.from} onChange={(e) => set("from", e.target.value)} placeholder="biomed@hospital.es" />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={f.secure} onChange={(e) => set("secure", e.target.checked)} className="h-4 w-4 accent-blue-600" />
              Usar TLS/SSL (puerto 465)
            </label>
            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-400">
                Sin SMTP, los avisos quedan registrados como <b>pendientes</b> aquí.
              </p>
              <Button onClick={() => save.mutate(f)}><Save size={15} /> Guardar SMTP</Button>
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="mb-2 text-xs font-medium text-slate-600">Enviar prueba</p>
            <div className="flex gap-2">
              <input className={inputCls} type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="destino@ejemplo.es" />
              <Button variant="secondary" onClick={() => testTo && test.mutate(testTo)} disabled={test.isPending}>
                <Send size={15} /> Enviar
              </Button>
            </div>
          </div>

          {msg && (
            <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              {msg.text}
            </p>
          )}
        </Card>

        <Card title="Copia de seguridad de la base de datos" actions={<Database size={15} className="text-slate-300" />}>
          <p className="mb-4 text-xs text-slate-500">
            Copia automática diaria (intervalo configurable con <code className="rounded bg-slate-100 px-1">BACKUP_INTERVAL_HOURS</code>) con
            verificación de integridad y retención de 7 días. Los archivos quedan en{" "}
            <code className="rounded bg-slate-100 px-1">apps/api/data/backups/</code>.
          </p>
          {settings?.backup?.lastAutomatic && (
            <p className="mb-3 text-xs text-slate-500">
              Última copia automática: <b className="text-slate-700">{fmtDate(settings.backup.lastAutomatic)}</b>
            </p>
          )}
          <div className="flex items-center justify-between">
            {backupMsg && (
              <p className={`text-xs ${backupMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>{backupMsg.text}</p>
            )}
            <Button variant="secondary" onClick={() => backup.mutate()} disabled={backup.isPending}>
              <Database size={15} /> {backup.isPending ? "Copiando…" : "Hacer copia ahora"}
            </Button>
          </div>
        </Card>

        <Card title={`Registro de notificaciones (${notifications?.length ?? 0})`} actions={<Paperclip size={15} className="text-slate-300" />}>
          {!notifications || notifications.length === 0 ? (
            <p className="text-sm text-slate-400">Todavía no hay notificaciones registradas.</p>
          ) : (
            <ul className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {notifications.map((n) => (
                <li key={n.id} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-700">{n.title}</p>
                      <p className="truncate text-xs text-slate-400">
                        <Mail size={11} className="mr-1 inline" />
                        {n.recipient} · {n.type} · {fmtDate(n.createdAt)} {n.sentAt && `· Enviado ${fmtDate(n.sentAt)}`}
                      </p>
                    </div>
                    <Badge status={n.status === "enviado" ? "operativo" : n.status === "pendiente" ? "proximo" : "averiado"}>{n.status}</Badge>
                  </div>
                  {n.message && <p className="mt-1.5 whitespace-pre-line text-xs text-slate-500">{n.message}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <ShareLinksCard />
      </div>
    </div>
  );
}

/** Enlaces de auditoría externa (solo lectura, caducables). */
function ShareLinksCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: links } = useQuery({
    queryKey: ["share-links"],
    queryFn: () => apiGet<Array<ShareLink & { expirado: boolean }>>("/api/share-links"),
  });

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["share-links"] });
  };

  const revoke = useMutation({
    mutationFn: (id: number) => apiPost(`/api/share-links/${id}/revoke`),
    onSuccess: () => {
      inval();
      setMsg({ ok: true, text: "Enlace revocado: ya no será accesible." });
      toast.success("Enlace revocado");
    },
    onError: (e) => { setMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  const copy = async (token: string) => {
    const url = `${window.location.origin}/compartido/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setMsg({ ok: true, text: "Enlace copiado al portapapeles." });
      toast.success("Enlace copiado al portapapeles");
    } catch {
      setMsg({ ok: true, text: url });
      toast.info("Copiado manualmente: enlace mostrado abajo");
    }
  };

  return (
    <Card title="Enlaces de auditoría externa (solo lectura)" actions={<Link2 size={15} className="text-slate-300" />}>
      <p className="mb-3 text-xs text-slate-500">
        Genera un enlace temporal y caducable para que un auditor externo vea el parque, el informe anual RD 1616/2009 y el libro de
        certificados, <b>sin cuenta de usuario</b> y sin acceso de escritura. Formato: <code className="rounded bg-slate-100 px-1">/compartido/:token</code>.
      </p>
      <div className="mb-4">
        <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Crear enlace</Button>
      </div>

      {msg && <p className={`mb-3 rounded-lg px-3 py-2 text-xs ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{msg.text}</p>}

      {!links || links.length === 0 ? (
        <EmptyState message="Sin enlaces de auditoría. Créalos cuando necesites acceso externo." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Etiqueta / Token</th>
                <th className="px-3 py-2">Creado por</th>
                <th className="px-3 py-2">Caduca</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {links.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <p className="font-medium text-slate-700">{l.label ?? "Enlace de auditoría"}</p>
                    <p className="font-mono text-[11px] text-slate-400">{l.token.slice(0, 14)}…</p>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{l.createdBy}</td>
                  <td className="px-3 py-2 text-slate-500">{fmtDate(l.expiresAt)}</td>
                  <td className="px-3 py-2">
                    <Badge status={l.expirado ? "averiado" : "operativo"}>{l.expirado ? "Caducado" : "Activo"}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      {!l.expirado && (
                        <>
                          <button title="Copiar enlace" onClick={() => copy(l.token)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-blue-600">
                            <ClipboardCopy size={13} />
                          </button>
                          <button title="Revocar" onClick={() => confirm(`¿Revocar el enlace "${l.label ?? l.token.slice(0, 8)}…"?`) && revoke.mutate(l.id)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                            <XCircle size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo enlace de auditoría">
        <CreateShareLinkForm
          onDone={(token) => {
            setCreateOpen(false);
            inval();
            copy(token);
          }}
        />
      </Modal>
    </Card>
  );
}

function CreateShareLinkForm({ onDone }: { onDone: (token: string) => void }) {
  const [days, setDays] = useState("30");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => apiPost<ShareLink>("/api/share-links", { days: Math.min(365, Math.max(1, Number(days) || 30)), label: label || undefined }),
    onSuccess: (l) => onDone(l.token),
    onError: (e) => setErr(e instanceof Error ? e.message : "Error"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Duración (días)" required>
          <input type="number" min={1} max={365} className={inputCls} value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Field label="Etiqueta (auditoría, fecha…)">
          <input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Auditoría ISO 9001 — marzo" />
        </Field>
      </div>
      <p className="text-xs text-slate-500">Al crear, se copia el enlace al portapapeles automáticamente.</p>
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={create.isPending}>Crear enlace</Button>
      </div>
    </form>
  );
}