import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { HeartPulse } from "lucide-react";
import { useAuth } from "../auth";
import { Button, Field, inputCls } from "../components/ui";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  // Las credenciales demo solo se rellenan en desarrollo; en producción el
  // formulario arranca vacío (no se publicita admin/admin123).
  const isDemo = import.meta.env.DEV;
  const [username, setUsername] = useState(isDemo ? "admin" : "");
  const [password, setPassword] = useState(isDemo ? "admin123" : "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(username, password);
      nav("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de conexión");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-slate-900 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl">
        <div className="mb-6 flex flex-col items-center">
          <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-500/15">
            <HeartPulse className="text-emerald-600" size={30} />
          </div>
          <h1 className="text-xl font-bold text-slate-800">Biomed CMMS</h1>
          <p className="text-sm text-slate-500">Gestión de equipos electromédicos</p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Usuario" required>
            <input className={inputCls} type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} />
          </Field>
          <Field label="Contraseña" required>
            <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </Field>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <Button type="submit" disabled={loading} className="w-full justify-center">
            {loading ? "Entrando…" : "Entrar"}
          </Button>
        </form>
        {isDemo && (
          <p className="mt-4 text-center text-xs text-slate-400">
            Demo: admin / admin123 · tecnico / tecnico123
          </p>
        )}
      </div>
    </div>
  );
}