import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Database, Mail, Paperclip, Save, Send } from "lucide-react";
import type { CenterSettings, Notification, SmtpSettings } from "@biomed/shared";
import { defaultCenterSettings, defaultSmtpSettings } from "@biomed/shared";
import { apiGet, apiPost, apiPut } from "../api";
import { Badge, Button, Card, Field, fmtDate, inputCls, PageHeader } from "../components/ui";

type SettingsResponse = {
  smtp: SmtpSettings;
  center: CenterSettings;
  flags: { requerirChecklistCierre: boolean };
};

const EMPTY_SMTP = (): SmtpSettings => ({ ...defaultSmtpSettings });

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export default function Settings() {
  const qc = useQueryClient();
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
    },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  });

  const saveCenter = useMutation<SettingsResponse, Error, CenterSettings>({
    mutationFn: (body: CenterSettings) => apiPut<SettingsResponse>("/api/settings", { center: body }),
    onSuccess: (d) => {
      setCenterForm(d.center);
      setCenterMsg({ ok: true, text: "Datos del centro sanitario guardados." });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setCenterMsg({ ok: false, text: (e as Error).message }),
  });

  const toggleFlag = useMutation({
    mutationFn: (value: boolean) => apiPut<SettingsResponse>("/api/settings", { requerirChecklistCierre: value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }),
    onError: (e) => setCenterMsg({ ok: false, text: (e as Error).message }),
  });

  const backup = useMutation<{ ok: boolean; path: string; size: number }, Error, void>({
    mutationFn: () => apiPost<{ ok: boolean; path: string; size: number }>("/api/admin/backup"),
    onSuccess: (res) => {
      setBackupMsg({ ok: true, text: `✅ Copia creada: ${res.path.split("/").pop()} (${fmtSize(res.size)}).` });
    },
    onError: (e) => setBackupMsg({ ok: false, text: `Error en el backup: ${(e as Error).message}` }),
  });

  const test = useMutation({
    mutationFn: (to: string) => apiPost<{ message: string }>("/api/settings/test", { to }),
    onSuccess: (d) => setMsg({ ok: true, text: d.message }),
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  });

  const f = form ?? settings?.smtp ?? EMPTY_SMTP();
  const set = (k: keyof SmtpSettings, v: string | number | boolean) => setForm({ ...f, [k]: v });
  const cf = centerForm ?? settings?.center ?? { ...defaultCenterSettings };
  const setC = (k: keyof CenterSettings, v: string) => setCenterForm({ ...cf, [k]: v });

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
            Genera una copia completa de la BD SQLite con retención de 7 días (los backups antiguos se eliminan solos). Los archivos quedan
            en <code className="rounded bg-slate-100 px-1">apps/api/data/backups/</code>.
          </p>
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
    </div>
  );
}