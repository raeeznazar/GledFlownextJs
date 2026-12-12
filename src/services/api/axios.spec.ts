import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const assign = vi.hoisted(() => {
  const fn = vi.fn();
  vi.stubGlobal("window", {
    localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    location: { pathname: "/transactions", search: "?page=2", assign: fn },
  });
  return fn;
});

import { api } from "@/services/api/axios";
import { useAuthStore } from "@/stores/auth-store";
import type { AuthMe } from "@/types";

const ME = { user: { id: "u1", name: "A", email: "a@example.test" } } as AuthMe;
const NEW_SESSION = {
  data: { data: { accessToken: "new", accessTokenExpiresAt: "2030-01-01T00:00:00Z", me: ME } },
};

/** Fails with 401 unless the request carries the fresh token. Records each call. */
function installAdapter(): string[] {
  const calls: string[] = [];
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    calls.push(`${config.url}|${String(config.headers.Authorization)}`);
    const response = { data: {}, status: 200, statusText: "OK", headers: {}, config };
    if (config.headers.Authorization === "Bearer new") return response;
    throw new AxiosError("unauthorized", "ERR_BAD_REQUEST", config, null, {
      ...response,
      status: 401,
      statusText: "Unauthorized",
    });
  };
  return calls;
}

describe("axios 401 handling", () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    assign.mockClear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends the in-memory access token", async () => {
    const calls = installAdapter();
    useAuthStore.setState({ accessToken: "new" });
    await api.get("/items");
    expect(calls).toEqual(["/items|Bearer new"]);
  });

  it("shares one refresh between concurrent 401s and retries each request once", async () => {
    const calls = installAdapter();
    const post = vi.spyOn(axios, "post").mockResolvedValue(NEW_SESSION);
    useAuthStore.setState({ accessToken: "stale" });

    await Promise.all([api.get("/a"), api.get("/b")]);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/auth/refresh");
    expect(calls.filter((c) => c.endsWith("Bearer new"))).toEqual(["/a|Bearer new", "/b|Bearer new"]);
    expect(useAuthStore.getState().accessToken).toBe("new");
  });

  it("does not refresh or retry a 401 from an auth endpoint", async () => {
    const calls = installAdapter();
    const post = vi.spyOn(axios, "post");

    await expect(api.post("/auth/login", {})).rejects.toMatchObject({ status: 401 });

    expect(post).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });

  it("ends the session and sends the user to login when the refresh fails", async () => {
    installAdapter();
    vi.spyOn(axios, "post").mockRejectedValue(new Error("refresh failed"));
    useAuthStore.setState({ accessToken: "stale", isAuthenticated: true });

    await expect(api.get("/a")).rejects.toMatchObject({ status: 401 });

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(assign).toHaveBeenCalledWith("/login?next=%2Ftransactions%3Fpage%3D2");
  });
});
