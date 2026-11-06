import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User, UserRole } from "@biomed/shared";
import { apiGet, apiPost, getToken, setCenterId, setToken } from "./api";

interface AuthSession {
  user: User;
  token: string;
}

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  hasRole: (...roles: UserRole[]) => boolean;
  /** Administrador global (gestiona centros y opera en cualquiera). */
  isSuperadmin: boolean;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  // Aplica un usuario: si no es superadmin, nunca conserva un centro heredado.
  const applyUser = useCallback((u: User) => {
    if (!u.superadmin) setCenterId(null);
    setUser(u);
  }, []);

  // Restaurar sesión desde el token guardado.
  // Con reintentos: una caída transitoria del API (reinicio, red) no debe
  // desloguear al usuario. Solo se descarta el token si falla definitivamente.
  useEffect(() => {
    const token = getToken();
    if (!token) {
      setReady(true);
      return;
    }
    let cancelled = false;
    const tryMe = async (attempt: number): Promise<void> => {
      try {
        const u = await apiGet<User>("/api/auth/me");
        if (!cancelled) applyUser(u);
      } catch {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
          if (!cancelled) return tryMe(attempt + 1);
        } else if (!cancelled) {
          setToken(null);
        }
      }
    };
    void tryMe(0).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [applyUser]);

  const login = useCallback(async (username: string, password: string) => {
    const session = await apiPost<AuthSession>("/api/auth/login", { username, password });
    setToken(session.token);
    applyUser(session.user);
  }, [applyUser]);

  const logout = useCallback(() => {
    setToken(null);
    setCenterId(null);
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (...roles: UserRole[]) => (user ? roles.includes(user.role) : false),
    [user]
  );

  const value = useMemo(
    () => ({ user, ready, login, logout, hasRole, isSuperadmin: user?.superadmin === true }),
    [user, ready, login, logout, hasRole]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}