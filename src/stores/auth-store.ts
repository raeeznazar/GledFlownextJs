"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthMe, AuthSessionResponse } from "@/types";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface AuthState {
  accessToken: string | null;
  accessTokenExpiresAt: string | null;
  me: AuthMe | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  login: (session: AuthSessionResponse) => void;
  clearSession: () => void;
  logout: () => void;
}

function toLegacyAuthUser(me: AuthMe): AuthUser {
  return {
    id: me.user.id,
    name: me.user.name,
    email: me.user.email ?? me.user.username ?? "",
    role: me.role.name,
  };
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      accessTokenExpiresAt: null,
      me: null,
      user: null,
      isAuthenticated: false,
      login: (session) =>
        set({
          accessToken: session.accessToken,
          accessTokenExpiresAt: session.accessTokenExpiresAt,
          me: session.me,
          user: toLegacyAuthUser(session.me),
          isAuthenticated: true,
        }),
      clearSession: () =>
        set({
          accessToken: null,
          accessTokenExpiresAt: null,
          me: null,
          user: null,
          isAuthenticated: false,
        }),
      logout: () => {
        set({
          accessToken: null,
          accessTokenExpiresAt: null,
          me: null,
          user: null,
          isAuthenticated: false,
        });
        if (typeof window !== "undefined") {
          void fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
          }).catch(() => {});
        }
      },
    }),
    { name: "business-os-auth" }
  )
);
