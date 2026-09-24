import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User, UserRole } from "@biomed/shared";
import { apiGet, apiPost, getToken, setToken } from "./api";

interface AuthSession {
  user: User;
  token: string;
}

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  hasRole: (...roles: UserRole[]) => boolean;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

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
        if (!cancelled) setUser(u);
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
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const session = await apiPost<AuthSession>("/api/auth/login", { email, password });
    setToken(session.token);
    setUser(session.user);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (...roles: UserRole[]) => (user ? roles.includes(user.role) : false),
    [user]
  );

  const value = useMemo(() => ({ user, ready, login, logout, hasRole }), [user, ready, login, logout, hasRole]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}