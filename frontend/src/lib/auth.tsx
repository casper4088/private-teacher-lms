"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, tokens } from "./api";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (login: string, password: string) => Promise<User>;
  register: (data: Record<string, unknown>) => Promise<User>;
  telegramLogin: (data: Record<string, unknown>) => Promise<User>;
  logout: () => void;
  reload: () => Promise<void>;
  setUser: (u: User) => void;
}

const AuthContext = createContext<AuthState | null>(null);

interface TokenPair {
  access_token: string;
  refresh_token: string;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.access && !tokens.refresh) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      setUser(await api<User>("/auth/me"));
    } catch {
      tokens.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial session restore from localStorage
    reload();
  }, [reload]);

  const finish = async (t: TokenPair) => {
    tokens.set(t.access_token, t.refresh_token);
    const me = await api<User>("/auth/me");
    setUser(me);
    return me;
  };

  const value: AuthState = {
    user,
    loading,
    reload,
    setUser,
    login: async (login, password) => finish(await api<TokenPair>("/auth/login", { method: "POST", body: { login, password } })),
    register: async (data) => finish(await api<TokenPair>("/auth/register", { method: "POST", body: data })),
    telegramLogin: async (data) => finish(await api<TokenPair>("/auth/telegram", { method: "POST", body: data })),
    logout: () => {
      tokens.clear();
      setUser(null);
      window.location.href = "/login";
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
