import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, ClipboardCopy, Database, Factory, ImagePlus, KeyRound, Link2, Mail, Paperclip, Play, Plus, Power, Save, Send, Trash2, Webhook, XCircle } from "lucide-react";
import type { Center, CenterSettings, Notification, Paged, PublicSettings, ShareLink, SmtpSettings, Supplier } from "@biomed/shared";
import { defaultCenterSettings, defaultSmtpSettings } from "@biomed/shared";
import { CENTER_CHANGED_EVENT, apiDelete, apiGet, apiPatch, apiPost, apiPut, getCenterId, setCenterId } from "../api";
import { Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader } from "../components/ui";
import { useToast } from "../components/Toast";
import { useAuth } from "../auth";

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
  const { isSuperadmin } = useAuth();
  const [form, setForm] = useState<SmtpSettings | null>(null);
  const [centerForm, setCenterForm] = useState<CenterSettings | null>(null);
  const [testTo, setTestTo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [centerMsg, setCenterMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Centro activo: cambia desde la barra lateral o desde "Trabajar aquí" (Centros),
  // así que se suscribe al evento en lugar de leerlo una sola vez.
  const [centerId, setCenterIdState] = useState<number | null>(getCenterId);
  useEffect(() => {
    const sync = () => setCenterIdState(getCenterId());
    window.addEventListener(CENTER_CHANGED_EVENT, sync);
    return () => window.removeEventListener(CENTER_CHANGED_EVENT, sync);
  }, []);

  // El superadmin con la vista "Todos los centros" no tiene centro activo y la API
  // responde 400 a /api/settings: no se pide y se explica en la interfaz (evita el
  // formulario vacío y los errores en consola). Al elegir centro se carga sola.
  const sinCentro = isSuperadmin && centerId == null;

  const { data: settings } = useQuery({
    queryKey: ["settings", centerId],
    queryFn: () => apiGet<SettingsResponse>("/api/settings"),
    enabled: !sinCentro,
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
      <PageHeader title="Configuración" subtitle="Centro sanitario, correo (SMTP), copias de seguridad, registro de notificaciones e integraciones (API pública y webhooks)." />

      <div className="grid gap-6 lg:grid-cols-2">
        {isSuperadmin && <CentersCard />}

        {sinCentro && (
          <Card title="Ajustes del centro" actions={<Building2 size={15} className="text-slate-300" />}>
            <div className="space-y-2 text-sm text-slate-600">
              <p>
                La ficha del centro, el servidor SMTP y el flag de checklist se guardan{" "}
                <b>por centro</b> y ahora mismo la vista está en <b>Todos los centros</b>, sin un centro
                activo, así que todavía no se cargan.
              </p>
              <p className="text-slate-500">
                Elige un centro en el selector <b>Centro</b> de la barra lateral (o pulsa{" "}
                <b>Trabajar aquí</b> en la tarjeta de centros) y estos ajustes aparecerán automáticamente.
              </p>
            </div>
          </Card>
        )}

        {!sinCentro && (
          <>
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
          </>
        )}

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
        <SuppliersCard />
      </div>

      <div className="mt-6">
        <IntegrationsCard />
      </div>

      <div className="mt-6">
        <ShareLinksCard />
      </div>
    </div>
  );
}

/** Gestión de centros multi‑centro (solo administrador global). */
function CentersCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [edit, setEdit] = useState<Center | null>(null);
  const active = getCenterId();

  const { data: centers } = useQuery({
    queryKey: ["centers"],
    queryFn: () => apiGet<Center[]>("/api/centers"),
  });

  const inval = () => qc.invalidateQueries({ queryKey: ["centers"] });

  const workHere = (id: number, name: string) => {
    setCenterId(id);
    qc.invalidateQueries();
    toast.success(`Mostrando el centro: ${name}`);
  };

  const toggleActive = useMutation({
    mutationFn: ({ id, active: next }: { id: number; active: boolean }) => apiPatch<Center>(`/api/centers/${id}`, { active: next }),
    onSuccess: () => { inval(); toast.success("Centro actualizado"); },
    onError: (e) => toast.error((e as Error).message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiDelete<{ ok: boolean }>(`/api/centers/${id}`),
    onSuccess: () => { inval(); toast.success("Centro eliminado"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo eliminar el centro"),
  });

  return (
    <Card title="Centros (multi‑centro)" actions={<Building2 size={15} className="text-slate-300" />}>
      <p className="mb-3 text-xs text-slate-500">
        Cada centro tiene sus equipos, OTs, repuestos y ajustes propios. Como administrador global puedes cambiar de centro desde la barra
        lateral (o ver todos) y dar de alta, editar o borrar los centros del sistema.
      </p>
      <div className="mb-4">
        <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Crear centro</Button>
      </div>

      {!centers || centers.length === 0 ? (
        <EmptyState message="Sin centros. Crea el primero para empezar a operar." />
      ) : (
        <ul className="space-y-2">
          {centers.map((c) => (
            <li key={c.id} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-700">
                    {c.name}
                    {active === c.id && <span className="ml-2"><Badge status="operativo">Activo ahora</Badge></span>}
                  </p>
                  <p className="font-mono text-[11px] text-slate-400">
                    {c.code} · {c.active ? "activo" : "inactivo"} · creado {fmtDate(c.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {active !== c.id && (
                    <button
                      title={c.active ? "Ver datos de este centro" : "El centro está inactivo"}
                      disabled={!c.active}
                      onClick={() => workHere(c.id, c.name)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Power size={13} />
                    </button>
                  )}
                  <button title="Editar" onClick={() => setEdit(c)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600">
                    <Save size={13} />
                  </button>
                  <button
                    title={c.active ? "Desactivar" : "Reactivar"}
                    onClick={() => toggleActive.mutate({ id: c.id, active: !c.active })}
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-100"
                  >
                    <Power size={13} />
                  </button>
                  <button
                    title={
                      active === c.id
                        ? "No puedes borrar el centro en el que estás trabajando"
                        : "Eliminar (solo si no tiene datos)"
                    }
                    disabled={active === c.id || remove.isPending}
                    onClick={() =>
                      confirm(
                        `¿Eliminar el centro "${c.name}"?\n\nSolo es posible si el centro está vacío (sin usuarios, equipos, OTs…); si tiene datos, desactívalo en su lugar para conservar el histórico.\n\nEsta acción no se puede deshacer.`
                      ) && remove.mutate(c.id)
                    }
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo centro">
        <CenterForm
          onDone={() => { setCreateOpen(false); inval(); toast.success("Centro creado"); }}
        />
      </Modal>
      <Modal open={edit != null} onClose={() => setEdit(null)} title={`Editar centro: ${edit?.name ?? ""}`}>
        {edit && (
          <CenterForm
            center={edit}
            onDone={() => { setEdit(null); inval(); toast.success("Centro actualizado"); }}
          />
        )}
      </Modal>
    </Card>
  );
}

function CenterForm({ center, onDone }: { center?: Center; onDone: () => void }) {
  const [name, setName] = useState(center?.name ?? "");
  const [code, setCode] = useState(center?.code ?? "");
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      center
        ? apiPatch<Center>(`/api/centers/${center.id}`, { name: name.trim(), code: code.trim() })
        : apiPost<Center>("/api/centers", { name: name.trim(), code: code.trim() }),
    onSuccess: onDone,
    onError: (e) => setErr(e instanceof Error ? e.message : "Error"),
  });
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2 && code.trim().length >= 2) save.mutate(); }}
      className="space-y-4"
    >
      <Field label="Nombre del centro" required>
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hospital General Universitario" />
      </Field>
      <Field label="Código (único, minúsculas/números/guiones)" required>
        <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="general" disabled={Boolean(center)} />
      </Field>
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={save.isPending || name.trim().length < 2 || code.trim().length < 2}>
          {save.isPending ? "Guardando…" : center ? "Guardar cambios" : "Crear centro"}
        </Button>
      </div>
    </form>
  );
}

/** Maestro de proveedores (ERP): reutilizables en contratos y órdenes de compra. */
function SuppliersCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [edit, setEdit] = useState<Supplier | null>(null);

  const { data: page } = useQuery({
    queryKey: ["suppliers", "settings"],
    queryFn: () => apiGet<Paged<Supplier>>("/api/suppliers?page=1&pageSize=100"),
  });

  const inval = () => qc.invalidateQueries({ queryKey: ["suppliers"] });

  const toggleActive = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) => apiPatch<Supplier>(`/api/suppliers/${id}`, { active }),
    onSuccess: () => { inval(); toast.success("Proveedor actualizado"); },
    onError: (e) => toast.error((e as Error).message),
  });
  const deactivate = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/suppliers/${id}`),
    onSuccess: () => { inval(); toast.success("Proveedor dado de baja"); },
    onError: (e) => toast.error((e as Error).message),
  });

  const rows = page?.items ?? [];

  return (
    <Card title="Proveedores (ERP)" actions={<Factory size={15} className="text-slate-300" />}>
      <p className="mb-3 text-xs text-slate-500">
        Maestro de proveedores por centro: dan de alta los contratos (Contratos &amp; garantías) y las órdenes de compra de repuestos
        (Repuestos → Pedidos). El CIF es único. Solo el admin puede modificarlos.
      </p>
      <div className="mb-4">
        <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Nuevo proveedor</Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState message="Sin proveedores. Crea el primero para usarlo en contratos y pedidos de compra." />
      ) : (
        <ul className="space-y-2">
          {rows.map((s) => (
            <li key={s.id} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-700">
                    {s.name}
                    {!s.active && <span className="ml-2"><Badge status="averiado">inactivo</Badge></span>}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    <span className="font-mono">{s.cif}</span>
                    {s.contactName && ` · ${s.contactName}`}
                    {s.email && ` · ${s.email}`}
                    {s.phone && ` · ${s.phone}`}
                  </p>
                  {s.address && <p className="truncate text-[11px] text-slate-400">{s.address}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button title="Editar" onClick={() => setEdit(s)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600">
                    <Save size={13} />
                  </button>
                  <button
                    title={s.active ? "Dar de baja" : "Reactivar"}
                    onClick={() => (s.active ? deactivate.mutate(s.id) : toggleActive.mutate({ id: s.id, active: true }))}
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Power size={13} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo proveedor">
        <SupplierForm onDone={() => { setCreateOpen(false); inval(); toast.success("Proveedor creado"); }} />
      </Modal>
      <Modal open={edit != null} onClose={() => setEdit(null)} title={`Editar proveedor: ${edit?.name ?? ""}`}>
        {edit && (
          <SupplierForm
            supplier={edit}
            onDone={() => { setEdit(null); inval(); toast.success("Proveedor actualizado"); }}
          />
        )}
      </Modal>
    </Card>
  );
}

function SupplierForm({ supplier, onDone }: { supplier?: Supplier; onDone: () => void }) {
  const [name, setName] = useState(supplier?.name ?? "");
  const [cif, setCif] = useState(supplier?.cif ?? "");
  const [contactName, setContactName] = useState(supplier?.contactName ?? "");
  const [email, setEmail] = useState(supplier?.email ?? "");
  const [phone, setPhone] = useState(supplier?.phone ?? "");
  const [address, setAddress] = useState(supplier?.address ?? "");
  const [notes, setNotes] = useState(supplier?.notes ?? "");
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      supplier
        ? apiPatch<Supplier>(`/api/suppliers/${supplier.id}`, {
            name: name.trim(), cif: cif.trim().toUpperCase(), contactName: contactName.trim() || null,
            email: email.trim() || null, phone: phone.trim() || null, address: address.trim() || null, notes: notes.trim() || null,
          })
        : apiPost<Supplier>("/api/suppliers", {
            name: name.trim(), cif: cif.trim().toUpperCase(), contactName: contactName.trim() || null,
            email: email.trim() || null, phone: phone.trim() || null, address: address.trim() || null, notes: notes.trim() || null,
          }),
    onSuccess: onDone,
    onError: (e) => setErr(e instanceof Error ? e.message : "Error"),
  });
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2 && cif.trim().length >= 3) save.mutate(); }}
      className="space-y-4"
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Razón social" required>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hospitalarios del Sur S.L." />
        </Field>
        <Field label="CIF/NIF" required>
          <input className={inputCls} value={cif} onChange={(e) => setCif(e.target.value)} placeholder="B12345678" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Persona de contacto">
          <input className={inputCls} value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Nombre y apellidos" />
        </Field>
        <Field label="Email">
          <input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="comercial@proveedor.com" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Teléfono">
          <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="912 345 678" />
        </Field>
        <Field label="Dirección">
          <input className={inputCls} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="C/ Sanidad 10, Madrid" />
        </Field>
      </div>
      <Field label="Notas / condiciones">
        <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Plazos de entrega, formas de pago…" />
      </Field>
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={save.isPending || name.trim().length < 2 || cif.trim().length < 3}>
          {save.isPending ? "Guardando…" : supplier ? "Guardar cambios" : "Crear proveedor"}
        </Button>
      </div>
    </form>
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

type ApiKeyRow = { id: number; name: string; keyPrefix: string; active: boolean; lastUsedAt: string | null; createdAt: string };
type WebhookRow = {
  id: number;
  name: string;
  url: string;
  events: string[];
  secret: string;
  active: boolean;
  createdBy: string;
  lastTriggeredAt: string | null;
  lastStatus: number | null;
  succeededCount: number;
  failedCount: number;
  createdAt: string;
};

const WEBHOOK_EVENT_LABELS: Record<string, string> = {
  "wo.completed": "OT completada",
  "aviso.created": "Aviso creado",
  "parts.low_stock": "Stock bajo mínimo",
  "nc.created": "No conformidad creada",
  "po.received": "Pedido de compra recibido",
};

/** Integraciones: API pública (claves de acceso) y webhooks de salida. */
function IntegrationsCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const [keyName, setKeyName] = useState("");
  const [revealed, setRevealed] = useState<string | null>(null);
  const [createWebhook, setCreateWebhook] = useState(false);
  const [hookMsg, setHookMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const inval = () => {
    qc.invalidateQueries({ queryKey: ["admin-api-keys"] });
    qc.invalidateQueries({ queryKey: ["admin-webhooks"] });
  };

  const { data: keys } = useQuery<ApiKeyRow[]>({
    queryKey: ["admin-api-keys"],
    queryFn: () => apiGet<ApiKeyRow[]>("/api/admin/api-keys"),
  });
  const { data: webhooks } = useQuery<WebhookRow[]>({
    queryKey: ["admin-webhooks"],
    queryFn: () => apiGet<WebhookRow[]>("/api/admin/webhooks"),
  });

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado al portapapeles`);
    } catch {
      toast.info(text);
    }
  };

  const createKey = useMutation({
    mutationFn: (name: string) => apiPost<{ secret: string }>("/api/admin/api-keys", { name }),
    onSuccess: (d) => {
      setRevealed(d.secret);
      setKeyName("");
      inval();
      toast.success("Clave API creada");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const toggleKey = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) => apiPatch(`/api/admin/api-keys/${id}`, { active }),
    onSuccess: () => inval(),
    onError: (e) => toast.error((e as Error).message),
  });

  const deleteKey = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/admin/api-keys/${id}`),
    onSuccess: () => { inval(); toast.success("Clave API eliminada"); },
    onError: (e) => toast.error((e as Error).message),
  });

  const toggleHook = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) => apiPatch(`/api/admin/webhooks/${id}`, { active }),
    onSuccess: () => { inval(); toast.success("Webhook actualizado"); },
    onError: (e) => { setHookMsg({ ok: false, text: (e as Error).message }); toast.error((e as Error).message); },
  });

  const deleteHook = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/admin/webhooks/${id}`),
    onSuccess: () => { inval(); toast.success("Webhook eliminado"); },
    onError: (e) => toast.error((e as Error).message),
  });

  const testHook = useMutation({
    mutationFn: (id: number) => apiPost<{ ok: boolean; message: string }>(`/api/admin/webhooks/${id}/test`),
    onSuccess: (d) => { inval(); d.ok ? toast.success(d.message) : toast.error(d.message); },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="API pública (claves de acceso)" actions={<KeyRound size={15} className="text-slate-300" />}>
        <p className="mb-3 text-xs text-slate-500">
          Permite a sistemas externos (BIE, HIS, cuadros de mando) leer <b>equipos</b> y <b>órdenes de trabajo</b> en modo solo lectura:
          <code className="mx-1 rounded bg-slate-100 px-1">GET /api/public/v1/equipment</code>,{" "}
          <code className="mx-1 rounded bg-slate-100 px-1">GET /api/public/v1/equipment/:id</code> y{" "}
          <code className="mx-1 rounded bg-slate-100 px-1">GET /api/public/v1/work-orders</code> con la cabecera{" "}
          <code className="rounded bg-slate-100 px-1">Authorization: Bearer bcm_…</code>. El secreto solo se muestra una vez.
        </p>

        {revealed && (
          <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2.5">
            <p className="mb-1 text-xs font-medium text-blue-800">
              Guarda ahora esta clave: no podrá volver a verse.
              <button title="Copiar" onClick={() => copy(revealed, "Secreto")} className="ml-2 inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-normal text-blue-700 hover:bg-blue-100">
                <ClipboardCopy size={11} /> Copiar
              </button>
            </p>
            <code className="block break-all font-mono text-xs text-blue-900">{revealed}</code>
          </div>
        )}

        <form
          onSubmit={(e) => { e.preventDefault(); if (keyName.trim().length >= 3) createKey.mutate(keyName.trim()); }}
          className="mb-4 flex gap-2"
        >
          <input className={inputCls} value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Nombre: HIS, BI, dashboards…" />
          <Button type="submit" disabled={createKey.isPending || keyName.trim().length < 3}><Plus size={15} /> Crear</Button>
        </form>

        {!keys || keys.length === 0 ? (
          <EmptyState message="Sin claves de API. Crea una para habilitar la API pública v1." />
        ) : (
          <ul className="space-y-2">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-700">{k.name}</p>
                  <p className="font-mono text-[11px] text-slate-400">
                    {k.keyPrefix}…{k.lastUsedAt ? ` · último uso ${fmtDate(k.lastUsedAt)}` : " · sin usar"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button title={k.active ? "Desactivar" : "Activar"} onClick={() => toggleKey.mutate({ id: k.id, active: !k.active })}>
                    <Badge status={k.active ? "operativo" : "averiado"}>{k.active ? "Activa" : "Inactiva"}</Badge>
                  </button>
                  <button
                    title="Eliminar"
                    onClick={() => confirm(`¿Eliminar la clave "${k.name}"? Los sistemas que la usen dejarán de acceder.`) && deleteKey.mutate(k.id)}
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Webhooks (eventos de negocio)" actions={<Webhook size={15} className="text-slate-300" />}>
        <p className="mb-3 text-xs text-slate-500">
          POST firmado con <b>HMAC-SHA256</b> a tu receptor cuando ocurre un evento. Cabeceras{" "}
          <code className="rounded bg-slate-100 px-1">X-Biomed-Event</code> y{" "}
          <code className="rounded bg-slate-100 px-1">X-Biomed-Signature: sha256=&lt;hmac del body&gt;</code>. Verifica la firma con el
          secreto para descartar transmisiones no auténticas.
        </p>

        <div className="mb-3 flex justify-between gap-2">
          <Button onClick={() => setCreateWebhook(true)}><Plus size={15} /> Crear webhook</Button>
        </div>
        {hookMsg && <p className={`mb-2 rounded-lg px-3 py-2 text-xs ${hookMsg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{hookMsg.text}</p>}

        {!webhooks || webhooks.length === 0 ? (
          <EmptyState message="Sin webhooks configurados. Al crear uno, recibirás los eventos seleccionados." />
        ) : (
          <ul className="max-h-[430px] space-y-2 overflow-y-auto pr-1">
            {webhooks.map((h) => (
              <li key={h.id} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium text-slate-700">{h.name}</p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {testHook.isPending ? null : (
                      <button title="Enviar evento de prueba" onClick={() => testHook.mutate(h.id)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600">
                        <Play size={13} />
                      </button>
                    )}
                    <button title={h.active ? "Desactivar" : "Activar"} onClick={() => toggleHook.mutate({ id: h.id, active: !h.active })}>
                      <Badge status={h.active ? "operativo" : "averiado"}>{h.active ? "Activo" : "Pausado"}</Badge>
                    </button>
                    <button
                      title="Eliminar"
                      onClick={() => confirm(`¿Eliminar el webhook "${h.name}"?`) && deleteHook.mutate(h.id)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">{h.url}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {h.events.map((ev) => (
                    <span key={ev} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                      {WEBHOOK_EVENT_LABELS[ev] ?? ev}
                    </span>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  {h.succeededCount} correctos · {h.failedCount} fallidos
                  {h.lastStatus && <span className="ml-1">· último HTTP {h.lastStatus}</span>}
                  {h.lastTriggeredAt && <span className="ml-1">· {fmtDate(h.lastTriggeredAt)}</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={createWebhook} onClose={() => setCreateWebhook(false)} title="Nuevo webhook">
        <CreateWebhookForm
          onDone={(secret) => {
            setCreateWebhook(false);
            inval();
            setHookMsg({ ok: true, text: "Webhook creado. Secreto de firma (solo se muestra una vez):" });
            toast.success("Webhook creado");
            copy(secret, "Secreto de firma");
          }}
        />
      </Modal>
    </div>
  );
}

function CreateWebhookForm({ onDone }: { onDone: (secret: string) => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => apiPost<{ secret: string }>("/api/admin/webhooks", { name, url, events }),
    onSuccess: (d) => onDone(d.secret),
    onError: (e) => setErr(e instanceof Error ? e.message : "Error"),
  });
  const toggleEv = (ev: string) =>
    setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (name.trim() && url.trim() && events.length > 0) create.mutate(); }}
      className="space-y-4"
    >
      <Field label="Nombre" required>
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Integración con BIE / proveedor…" />
      </Field>
      <Field label="URL receptora" required>
        <input className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://integrador.servicio.es/hook" />
      </Field>
      <div>
        <p className="mb-1.5 text-xs font-medium text-slate-600">Eventos (mín. 1)</p>
        <div className="space-y-1.5">
          {Object.entries(WEBHOOK_EVENT_LABELS).map(([ev, label]) => (
            <label key={ev} className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={events.includes(ev)} onChange={() => toggleEv(ev)} />
              <span>{label}</span>
              <code className="rounded bg-slate-100 px-1 text-[10px] text-slate-400">{ev}</code>
            </label>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-500">Se genera un secreto automáticamente para firmar las peticiones; se muestra al crear.</p>
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={create.isPending || !name.trim() || !url.trim() || events.length === 0}>Crear webhook</Button>
      </div>
    </form>
  );
}