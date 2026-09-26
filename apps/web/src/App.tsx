import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import type { UserRole } from "@biomed/shared";

// Code-splitting por ruta: cada página (y sus librerías pesadas, p. ej. jsPDF)
// se descarga bajo demanda en su propio chunk.
const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const EquipmentList = lazy(() => import("./pages/EquipmentList"));
const EquipmentDetail = lazy(() => import("./pages/EquipmentDetail"));
const WorkOrders = lazy(() => import("./pages/WorkOrders"));
const PM = lazy(() => import("./pages/PM"));
const Requests = lazy(() => import("./pages/Requests"));
const Tests = lazy(() => import("./pages/Tests"));
const Calibration = lazy(() => import("./pages/Calibration"));
const EquipmentReportPage = lazy(() => import("./pages/EquipmentReport"));
const Reports = lazy(() => import("./pages/Reports"));
const InformeVisita = lazy(() => import("./pages/InformeVisita"));
const CalendarioPM = lazy(() => import("./pages/CalendarioPM"));
const ImprimirOt = lazy(() => import("./pages/ImprimirOt"));
const Agenda = lazy(() => import("./pages/Agenda"));
const Calidad = lazy(() => import("./pages/Calidad"));
const Users = lazy(() => import("./pages/Users"));
const Settings = lazy(() => import("./pages/Settings"));
const Parts = lazy(() => import("./pages/Parts"));
const Contracts = lazy(() => import("./pages/Contracts"));
const Certificates = lazy(() => import("./pages/Certificates"));
const Audit = lazy(() => import("./pages/Audit"));
const AvisoPublico = lazy(() => import("./pages/AvisoPublico"));
const Compartido = lazy(() => import("./pages/Compartido"));
import Layout from "./components/Layout";

function PageLoader() {
  return <div className="min-h-screen grid place-items-center text-slate-400">Cargando…</div>;
}

function RequireAuth() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="min-h-screen grid place-items-center text-slate-400">Cargando sesión…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function RequireRole({ roles }: { roles: UserRole[] }) {
  const { user, ready } = useAuth();
  if (!ready) return <div className="min-h-screen grid place-items-center text-slate-400">Cargando sesión…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/aviso" element={<AvisoPublico />} />
        <Route path="/compartido/:token" element={<Compartido />} />
        <Route element={<RequireAuth />}>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="equipos" element={<EquipmentList />} />
            <Route path="equipos/:id" element={<EquipmentDetail />} />
            <Route path="equipos/:id/informe" element={<EquipmentReportPage />} />
            <Route path="ordenes" element={<WorkOrders />} />
            <Route path="ordenes/:id/imprimir" element={<ImprimirOt />} />
            <Route path="pm" element={<PM />} />
            <Route path="calendario" element={<CalendarioPM />} />
            <Route path="avisos" element={<Requests />} />
            <Route path="verificaciones" element={<Tests />} />
            <Route path="calibracion" element={<Calibration />} />
            <Route path="informes" element={<Reports />} />
            <Route path="informe-visita" element={<InformeVisita />} />
            <Route element={<RequireRole roles={["admin", "tecnico"]} />}>
              <Route path="repuestos" element={<Parts />} />
              <Route path="contratos" element={<Contracts />} />
              <Route path="certificados" element={<Certificates />} />
              <Route path="agenda" element={<Agenda />} />
              <Route path="calidad" element={<Calidad />} />
            </Route>
            <Route element={<RequireRole roles={["admin"]} />}>
              <Route path="usuarios" element={<Users />} />
              <Route path="configuracion" element={<Settings />} />
              <Route path="auditoria" element={<Audit />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}