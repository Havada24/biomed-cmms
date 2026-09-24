import { NavLink, Outlet } from "react-router-dom";
import { BarChart3, Bell, BookMarked, Boxes, CalendarDays, CalendarRange, ClipboardList, FileSignature, Gauge, HeartPulse, History, LayoutDashboard, LogOut, Package, Settings as SettingsIcon, ShieldAlert, ShieldCheck, TestTubes, Users } from "lucide-react";
import { useAuth } from "../auth";
import { humanize, Badge } from "./ui";
import AlertStrip from "./AlertStrip";
import NotificationBell from "./NotificationBell";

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
  const { user, logout, hasRole } = useAuth();
  const showAdmin = hasRole("admin");
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-900 text-slate-300">
        <div className="flex items-center gap-2 px-5 py-5">
          <HeartPulse className="text-emerald-400" size={26} />
          <div>
            <p className="font-bold leading-tight text-white">Biomed CMMS</p>
            <p className="text-[11px] text-slate-400">Electromedicina</p>
          </div>
        </div>
        <nav className="mt-2 flex-1 space-y-1 px-3">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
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
          <div className="mb-3 flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-slate-700 text-sm font-bold text-white">
              {user?.name?.[0] ?? "?"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{user?.name}</p>
              <Badge status={user?.role ?? ""}>{humanize(user?.role ?? "")}</Badge>
            </div>
          </div>
          <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white">
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-x-hidden">
        <AlertStrip />
        <div className="mx-auto max-w-7xl px-8 py-8">
          <Outlet />
        </div>
        <div className="fixed right-6 top-6 z-40">
          <NotificationBell />
        </div>
      </main>
    </div>
  );
}