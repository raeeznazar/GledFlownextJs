"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthMe, AuthSessionResponse } from "@/types";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

interface AuthState {
  /** In memory only: never persisted. Restored through the refresh cookie on page load. */
  accessToken: string | null;
  accessTokenExpiresAt: string | null;
  me: AuthMe | null;
  /** Derived from `me` by `toAuthUser` on every write; never set independently. */
  user: AuthUser | null;
  isAuthenticated: boolean;
  /** False until the first login/refresh/clear settles, so guards do not redirect too early. */
  sessionChecked: boolean;
  login: (session: AuthSessionResponse) => void;
  clearSession: () => void;
  /** Replaces the signed-in user's own fields after a profile edit. */
  patchMeUser: (user: AuthMe["user"]) => void;
}

const EMPTY_SESSION = {
  accessToken: null,
  accessTokenExpiresAt: null,
  me: null,
  user: null,
  isAuthenticated: false,
  sessionChecked: true,
} as const;

function toAuthUser(me: AuthMe): AuthUser {
  return { id: me.user.id, name: me.user.name, email: me.user.email ?? me.user.username ?? "" };
}

/** Bump when the persisted shape changes; `migrate` drops anything older. */
const PERSIST_VERSION = 2;

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      ...EMPTY_SESSION,
      sessionChecked: false,
      login: (session) =>
        set({
          accessToken: session.accessToken,
          accessTokenExpiresAt: session.accessTokenExpiresAt,
          me: session.me,
          user: toAuthUser(session.me),
          isAuthenticated: true,
          sessionChecked: true,
        }),
      patchMeUser: (user) =>
        set((state) => (state.me
            ? { me: { ...state.me, user }, user: toAuthUser({ ...state.me, user }) }
            : state)),
      clearSession: () => set(EMPTY_SESSION),
    }),
    {
      name: "business-os-auth",
      version: PERSIST_VERSION,
      // Only the non-secret profile is kept; tokens and auth flags stay in memory.
      partialize: (state) => ({ me: state.me }),
      // Old versions persisted the access token: discard that shape entirely.
      migrate: () => ({ me: null }),
    },
  ),
);
