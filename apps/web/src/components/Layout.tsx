import { NavLink, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Bell, BookMarked, Boxes, Building2, CalendarDays, CalendarRange, ClipboardList, FileSignature, Gauge, HeartPulse, History, KeyRound, LayoutDashboard, LogOut, Menu, Moon, Package, ScanLine, Settings as SettingsIcon, ShieldAlert, ShieldCheck, Sun, TestTubes, Users, X } from "lucide-react";
import type { Center, PublicSettings } from "@biomed/shared";
import { useAuth } from "../auth";
import { humanize, Badge, Button, Field, inputCls, Modal } from "./ui";
import { apiGet, apiPost, getCenterId, setCenterId } from "../api";
import { useTheme } from "../theme";
import { useToast } from "./Toast";
import AlertStrip from "./AlertStrip";
import NotificationBell from "./NotificationBell";
import OfflineBanner from "./OfflineBanner";
import QrScanner from "./QrScanner";
import PushToggle from "./PushToggle";

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/equipos", label: "Inventario", icon: Package },
  { to: "/ordenes", label: "Órdenes de trabajo", icon: ClipboardList },
  { to: "/pm", label: "Mantenimiento preventivo", icon: ShieldCheck },
  { to: "/calendario", label: "Calendario PM", icon: CalendarDays },
  { to: "/agenda", label: "Agenda del técnico", icon: CalendarRange },
  { to: "/avisos", label: "Avisos de avería", icon: Bell },
  { to: "/verificaciones", label: "Verificaciones IEC 62353", icon: TestTubes },
  { to: "/calibracion", label: "Calibración 17025", icon: Gauge },
  { to: "/repuestos", label: "Repuestos", icon: Boxes },
  { to: "/contratos", label: "Contratos y garantías", icon: FileSignature },
  { to: "/certificados", label: "Libro de certificados", icon: BookMarked },
  { to: "/calidad", label: "Calidad ISO 9001", icon: ShieldAlert },
  { to: "/informes", label: "Informes", icon: BarChart3 },
];

const adminNav = [
  { to: "/usuarios", label: "Usuarios", icon: Users },
  { to: "/auditoria", label: "Auditoría", icon: History },
  { to: "/configuracion", label: "Configuración", icon: SettingsIcon },
];

export default function Layout() {
  const { user, logout, hasRole, isSuperadmin } = useAuth();
  const { theme, toggle } = useTheme();
  const queryClient = useQueryClient();
  const showAdmin = hasRole("admin");
  const [passOpen, setPassOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  // Cualquier pantalla (p. ej. el Dashboard) puede pedir el escáner QR con un
  // evento, sin tener que replicar el modal en cada página.
  useEffect(() => {
    const open = () => setScanOpen(true);
    window.addEventListener("biomed:open-qr", open);
    return () => window.removeEventListener("biomed:open-qr", open);
  }, []);
  // Al navegar (móvil) el drawer se cierra solo
  const closeOnNav = () => setMobileOpen(false);
  const { data: pub } = useQuery({
    queryKey: ["settings-public"],
    queryFn: () => apiGet<PublicSettings>("/api/settings/public"),
  });
  const { data: centers } = useQuery({
    queryKey: ["centers"],
    queryFn: () => apiGet<Center[]>("/api/centers"),
    enabled: isSuperadmin,
  });
  const logo = pub?.center.logo;
  return (
    <div className="min-h-screen lg:flex">
      {/* Barra superior en móvil/tablet */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3 text-white lg:hidden">
        <button onClick={() => setMobileOpen(true)} aria-label="Abrir menú de navegación" className="rounded-lg p-1.5 hover:bg-slate-800">
          <Menu size={22} />
        </button>
        <div className="flex min-w-0 items-center gap-2">
          {logo ? (
            <img src={logo} alt="Logo del centro" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
          ) : (
            <HeartPulse className="text-emerald-400" size={20} />
          )}
          <p className="truncate font-bold leading-tight">Biomed CMMS</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setScanOpen(true)} aria-label="Escanear QR de equipo" className="rounded-lg p-1.5 hover:bg-slate-800">
            <ScanLine size={20} />
          </button>
          <NotificationBell />
        </div>
      </header>

      {/* Overlay del drawer en móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/60 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden="true" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-slate-900 text-slate-300 transition-transform duration-200 dark:border-slate-800 lg:static lg:z-auto lg:w-60 lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2 px-5 py-5">
          {logo ? (
            <img src={logo} alt="Logo del centro" className="h-11 w-11 shrink-0 rounded-lg object-contain" />
          ) : (
            <HeartPulse className="text-emerald-400" size={26} />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-bold leading-tight text-white">Biomed CMMS</p>
            <p className="truncate text-[11px] text-slate-400">{pub?.center.hospitalName && pub.center.hospitalName.length > 24 ? `${pub.center.hospitalName.slice(0, 24)}…` : pub?.center.hospitalName || "Electromedicina"}</p>
          </div>
          <button onClick={() => setMobileOpen(false)} aria-label="Cerrar menú" className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden">
            <X size={18} />
          </button>
        </div>
        <nav className="mt-2 flex-1 space-y-1 overflow-y-auto px-3">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={closeOnNav}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive ? "bg-slate-700 text-white" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`
              }
            >
              <Icon size={17} />
              {label}
            </NavLink>
          ))}
          {showAdmin && (
            <>
              <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Administración</p>
              {adminNav.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={closeOnNav}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive ? "bg-slate-700 text-white" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                    }`
                  }
                >
                  <Icon size={17} />
                  {label}
                </NavLink>
              ))}
            </>
          )}
        </nav>
        <div className="border-t border-slate-800 p-4">
          {isSuperadmin && (
            <div className="mb-3">
              <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <Building2 size={12} /> Centro
              </label>
              <select
                value={getCenterId() ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  setCenterId(v ? Number(v) : null);
                  queryClient.invalidateQueries();
                }}
                title="El superadministrador puede ver todos los centros o acotar la vista a uno"
                className="w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Todos los centros</option>
                {centers?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="mb-3 flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-slate-700 text-sm font-bold text-white">
              {user?.name?.[0] ?? "?"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{user?.name}</p>
              <p className="truncate font-mono text-[10px] text-slate-400">{user?.username}</p>
              <Badge status={user?.role ?? ""}>{humanize(user?.role ?? "")}</Badge>
              {isSuperadmin && <p className="truncate text-[10px] text-emerald-400">Administrador global</p>}
            </div>
          </div>
          <button onClick={toggle} title={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white">
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />} {theme === "dark" ? "Modo claro" : "Modo oscuro"}
          </button>
          <button onClick={() => setPassOpen(true)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white">
            <KeyRound size={16} /> Cambiar contraseña
          </button>
          <PushToggle />
          <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white">
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-x-hidden">
        <OfflineBanner />
        <AlertStrip />
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </div>
        <div className="fixed right-6 top-6 z-30 hidden lg:flex lg:items-center lg:gap-2">
          <button
            onClick={() => setScanOpen(true)}
            title="Escanear QR de equipo"
            className="grid h-10 w-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <ScanLine size={18} />
          </button>
          <NotificationBell />
        </div>
      </main>
      <Modal open={passOpen} onClose={() => setPassOpen(false)} title="Cambiar mi contraseña">
        <ChangePassword onDone={() => setPassOpen(false)} />
      </Modal>
      <QrScanner open={scanOpen} onClose={() => setScanOpen(false)} />
    </div>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const mut = useMutation({
    mutationFn: () => apiPost("/api/auth/change-password", { currentPassword: current, newPassword: next }),
    onSuccess: () => {
      toast.success("Contraseña actualizada correctamente");
      onDone();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo cambiar la contraseña"),
  });
  const mismatch = confirm !== next;
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (!mismatch) mut.mutate(); }}
      className="space-y-4"
    >
      <Field label="Contraseña actual" required>
        <input className={inputCls} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
      </Field>
      <Field label="Nueva contraseña (mín. 6)" required>
        <input className={inputCls} type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
      </Field>
      <Field label="Repite la nueva contraseña" required>
        <input className={inputCls} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
      </Field>
      {mismatch && next && <p className="text-xs text-rose-600">Las contraseñas no coinciden</p>}
      {mut.isError && <p className="text-xs text-rose-600">{mut.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" type="button" onClick={onDone}>Cancelar</Button>
        <Button type="submit" disabled={!current || next.length < 6 || mismatch || mut.isPending}>
          {mut.isPending ? "Guardando…" : "Guardar contraseña"}
        </Button>
      </div>
    </form>
  );
}