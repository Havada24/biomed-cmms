import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Paperclip, Send, Save } from "lucide-react";
import type { Notification, SmtpSettings } from "@biomed/shared";
import { defaultSmtpSettings } from "@biomed/shared";
import { apiGet, apiPost, apiPut } from "../api";
import { Badge, Button, Card, Field, fmtDate, inputCls, PageHeader } from "../components/ui";

const EMPTY = (): SmtpSettings => ({ ...defaultSmtpSettings });

export default function Settings() {
  const qc = useQueryClient();
  const [form, setForm] = useState<SmtpSettings | null>(null);
  const [testTo, setTestTo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiGet<{ smtp: SmtpSettings }>("/api/settings"),
  });
  const { data: notifications } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => apiGet<Notification[]>("/api/notifications"),
    refetchInterval: 30_000,
  });

  const save = useMutation<{ smtp: SmtpSettings }, Error, SmtpSettings>({
    mutationFn: (body: SmtpSettings) => apiPut("/api/settings", body),
    onSuccess: (d: { smtp: SmtpSettings }) => {
      setForm(d.smtp);
      setMsg({ ok: true, text: "Configuración SMTP guardada." });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  });

  const test = useMutation({
    mutationFn: (to: string) => apiPost<{ message: string }>("/api/settings/test", { to }),
    onSuccess: (d) => setMsg({ ok: true, text: d.message }),
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  });

  const f = form ?? settings?.smtp ?? EMPTY();
  const set = (k: keyof SmtpSettings, v: string | number | boolean) => setForm({ ...f, [k]: v });

  return (
    <div>
      <PageHeader title="Configuración" subtitle="Correo electrónico (SMTP) y registro de notificaciones." />

      <div className="grid gap-6 lg:grid-cols-2">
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
              <Button onClick={() => save.mutate(f)}><Save size={15} /> Guardar cambios</Button>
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