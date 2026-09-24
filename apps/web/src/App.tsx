import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import type { UserRole } from "@biomed/shared";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import EquipmentList from "./pages/EquipmentList";
import EquipmentDetail from "./pages/EquipmentDetail";
import WorkOrders from "./pages/WorkOrders";
import PM from "./pages/PM";
import Requests from "./pages/Requests";
import Tests from "./pages/Tests";
import Calibration from "./pages/Calibration";
import EquipmentReportPage from "./pages/EquipmentReport";
import Reports from "./pages/Reports";
import InformeVisita from "./pages/InformeVisita";
import CalendarioPM from "./pages/CalendarioPM";
import ImprimirOt from "./pages/ImprimirOt";
import Agenda from "./pages/Agenda";
import Calidad from "./pages/Calidad";
import Users from "./pages/Users";
import Settings from "./pages/Settings";
import Parts from "./pages/Parts";
import Contracts from "./pages/Contracts";
import Certificates from "./pages/Certificates";
import Audit from "./pages/Audit";
import AvisoPublico from "./pages/AvisoPublico";
import Compartido from "./pages/Compartido";
import Layout from "./components/Layout";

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
  );
}