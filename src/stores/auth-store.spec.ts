import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const shim = {
    getItem: (k: string): string | null => data.get(k) ?? null,
    setItem: (k: string, v: string): void => void data.set(k, v),
    removeItem: (k: string): void => void data.delete(k),
  };
  vi.stubGlobal("window", { localStorage: shim });
  return data;
});

import { useAuthStore } from "@/stores/auth-store";
import type { AuthMe, AuthSessionResponse } from "@/types";

const ME: AuthMe = {
  user: {
    id: "u1",
    name: "Asha Rao",
    email: "asha@example.test",
    username: null,
    phone: null,
    status: "active",
    mustChangePassword: false,
    lastActiveAt: null,
    createdAt: "2030-01-01T00:00:00Z",
  },
  role: { id: "r1", name: "Staff", description: null, experience: "operations", status: "active" },
  permissions: ["item:view"],
  permissionsVersion: 1,
  business: null,
};

const SESSION: AuthSessionResponse = {
  accessToken: "secret-access-token",
  accessTokenExpiresAt: "2030-01-01T00:15:00Z",
  me: ME,
};

describe("auth store", () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    storage.clear();
  });

  it("never persists the access token or auth flags", () => {
    useAuthStore.getState().login(SESSION);
    const raw = storage.get("business-os-auth") ?? "";
    expect(raw).not.toContain("secret-access-token");
    const persisted = JSON.parse(raw) as { state: Record<string, unknown>; version: number };
    expect(Object.keys(persisted.state)).toEqual(["me"]);
    expect(persisted.version).toBe(2);
  });

  it("keeps the token in memory and derives user from me", () => {
    useAuthStore.getState().login(SESSION);
    const state = useAuthStore.getState();
    expect(state.accessToken).toBe("secret-access-token");
    expect(state.isAuthenticated).toBe(true);
    expect(state.user).toEqual({ id: "u1", name: "Asha Rao", email: "asha@example.test" });
  });

  it("patchMeUser updates me and the derived user together", () => {
    useAuthStore.getState().login(SESSION);
    useAuthStore.getState().patchMeUser({ ...ME.user, name: "Asha R", email: "new@example.test" });
    const state = useAuthStore.getState();
    expect(state.me?.user.name).toBe("Asha R");
    expect(state.user).toEqual({ id: "u1", name: "Asha R", email: "new@example.test" });
  });

  it("clearSession resets everything and marks the session as checked", () => {
    useAuthStore.getState().login(SESSION);
    useAuthStore.getState().clearSession();
    const state = useAuthStore.getState();
    expect(state).toMatchObject({
      accessToken: null,
      accessTokenExpiresAt: null,
      me: null,
      user: null,
      isAuthenticated: false,
      sessionChecked: true,
    });
  });

  it("drops the old persisted shape (including its access token) on migrate", async () => {
    storage.set(
      "business-os-auth",
      JSON.stringify({
        state: { accessToken: "old-token", isAuthenticated: true, me: ME, user: {} },
        version: 0,
      }),
    );
    await useAuthStore.persist.rehydrate();
    const state = useAuthStore.getState();
    expect(state.accessToken).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.me).toBeNull();
  });
});
