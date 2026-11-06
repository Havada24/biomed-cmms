import { useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus, UserCog, KeyRound } from "lucide-react";
import type { Center, User, UserRole } from "@biomed/shared";
import { USER_ROLES } from "@biomed/shared";
import { apiGet, apiPatch, apiPost } from "../api";
import { Badge, Button, Card, Field, fmtDate, humanize, inputCls, Modal, PageHeader } from "../components/ui";
import { SortableTh, useSortableRows } from "../components/useSortableRows";
import { useToast } from "../components/Toast";

export default function Users() {
  const qc = useQueryClient();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);

  const { data: users, isLoading } = useQuery({ queryKey: ["users"], queryFn: () => apiGet<User[]>("/api/users") });
  const { data: centers } = useQuery({ queryKey: ["centers"], queryFn: () => apiGet<Center[]>("/api/centers") });
  const centerName = useMemo(() => new Map((centers ?? []).map((c) => [c.id, c.name])), [centers]);
  const { sorted: rows, sortKey, dir, toggle } = useSortableRows(users ?? [], { key: "name" });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Partial<Pick<User, "role" | "active">> }) => apiPatch(`/api/users/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users"] });
      toast.success("Usuario actualizado");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo actualizar el usuario"),
  });

  return (
    <div>
      <PageHeader
        title="Usuarios"
        subtitle="Gestión de cuentas del servicio: roles y estado de acceso."
        actions={<Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Nuevo usuario</Button>}
      />

      {isLoading ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">Cargando…</p>
      ) : (
        <Card>
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400 dark:border-slate-800">
                  <SortableTh k="name" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Nombre</SortableTh>
                  <SortableTh k="username" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Usuario</SortableTh>
                  <SortableTh k="email" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Email</SortableTh>
                  <SortableTh k="role" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Rol</SortableTh>
                  <SortableTh k="centerId" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Centro</SortableTh>
                  <SortableTh k="active" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Acceso</SortableTh>
                  <SortableTh k="createdAt" sortKey={sortKey} dir={dir} onToggle={toggle} className="px-3 py-2 text-left">Alta</SortableTh>
                  <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-400">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="border-b border-slate-50 last:border-0">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2 font-medium text-slate-700">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-700 text-xs font-bold text-white">{u.name[0]}</span>
                        {u.name}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs font-medium text-slate-700">{u.username}</td>
                    <td className="px-3 py-2.5 text-slate-500">{u.email}</td>
                    <td className="px-3 py-2.5">
                      <select
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        value={u.role}
                        onChange={(e) => patch.mutate({ id: u.id, body: { role: e.target.value as UserRole } })}
                      >
                        {USER_ROLES.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      {u.superadmin ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                          <Building2 size={12} /> Global
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Building2 size={12} /> {centerName.get(u.centerId ?? 0) ?? "—"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        onClick={() => patch.mutate({ id: u.id, body: { active: !u.active } })}
                        title="Activar / desactivar acceso"
                      >
                        <Badge status={u.active ? "operativo" : "baja"}>{u.active ? "Activo" : "Desactivado"}</Badge>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-400">{fmtDate(u.createdAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        onClick={() => setResetFor(u)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                        title="Establecer una nueva contraseña"
                      >
                        <KeyRound size={13} className="mr-1 inline" /> Reset contraseña
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo usuario">
        <CreateUser onDone={() => { setCreateOpen(false); qc.invalidateQueries({ queryKey: ["users"] }); }} />
      </Modal>
      <Modal open={Boolean(resetFor)} onClose={() => setResetFor(null)} title={`Reset contraseña — ${resetFor?.name ?? ""}`}>
        {resetFor && <ResetPassword user={resetFor} onDone={() => { setResetFor(null); qc.invalidateQueries({ queryKey: ["users"] }); }} />}
      </Modal>
    </div>
  );
}

function ResetPassword({ user, onDone }: { user: User; onDone: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mut = useMutation({
    mutationFn: () => apiPost(`/api/users/${user.id}/reset-password`, { newPassword: password }),
    onSuccess: () => {
      toast.success(`Contraseña de ${user.name} restablecida`);
      onDone();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo restablecer la contraseña"),
  });
  const mismatch = confirm !== password;
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (!mismatch) mut.mutate(); }}
      className="space-y-4"
    >
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        {user.username} ({user.email}) — se establece una nueva contraseña de acceso.
      </p>
      <Field label="Nueva contraseña (mín. 6)" required>
        <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </Field>
      <Field label="Repite la contraseña" required>
        <input className={inputCls} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
      </Field>
      {mismatch && password && <p className="text-xs text-rose-600">Las contraseñas no coinciden</p>}
      {mut.isError && <p className="text-xs text-rose-600">{mut.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" type="button" onClick={onDone}>Cancelar</Button>
        <Button type="submit" disabled={password.length < 6 || mismatch || mut.isPending}>
          {mut.isPending ? "Guardando…" : "Establecer contraseña"}
        </Button>
      </div>
    </form>
  );
}

function CreateUser({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("tecnico");
  const [error, setError] = useState("");

  const mut = useMutation({
    mutationFn: () => apiPost("/api/auth/register", { name, username, email, password, role }),
    onSuccess: () => {
      toast.success("Usuario creado");
      onDone();
    },
    onError: (e) => { setError((e as Error).message); toast.error((e as Error).message); },
  });

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); setError(""); mut.mutate(); }}
      className="space-y-4"
    >
      <Field label="Nombre" required>
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre y apellidos" />
      </Field>
      <Field label="Usuario (para iniciar sesión)" required>
        <input
          className={inputCls}
          value={username}
          onChange={(e) => setUsername(e.target.value.toLowerCase())}
          placeholder="luis.tecnico"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          pattern="[a-zA-Z0-9._-]{3,32}"
          title="3-32 caracteres: letras, números, punto, guion o guion bajo"
        />
      </Field>
      <Field label="Email" required>
        <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="usuario@hospital.local" />
      </Field>
      <Field label="Contraseña (mín. 6)" required>
        <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Rol">
        <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
          {USER_ROLES.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
        </select>
      </Field>
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400"><UserCog size={14} /> El rol define permisos en la app</span>
        <Button type="submit" disabled={!name || !/^[a-zA-Z0-9._-]{3,32}$/.test(username) || !email || password.length < 6}>Crear usuario</Button>
      </div>
    </form>
  );
}