import { beforeEach, describe, expect, it, vi } from "vitest";

const authenticateRequest = vi.fn();
const loadCurrentUser = vi.fn();

vi.mock("@/lib/auth/require-auth", () => ({ authenticateRequest }));
vi.mock("@/lib/auth/current-user", () => ({ loadCurrentUser }));

const { requirePermission } = await import("@/lib/auth/require-permission");

const REQUEST = {} as never;

describe("requirePermission", () => {
  beforeEach(() => {
    authenticateRequest.mockReset();
    loadCurrentUser.mockReset();
  });

  it("passes the authentication failure through", async () => {
    authenticateRequest.mockResolvedValue({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID", message: "nope" });

    const result = await requirePermission(REQUEST, "user:manage");

    expect(result).toEqual({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID", message: "nope" });
    expect(loadCurrentUser).not.toHaveBeenCalled();
  });

  it("passes a current-user failure (revoked session / inactive user) through", async () => {
    authenticateRequest.mockResolvedValue({ ok: true, userId: "u1", sessionId: "s1" });
    loadCurrentUser.mockResolvedValue({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID", message: "ended" });

    const result = await requirePermission(REQUEST, "user:manage");

    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("returns 403 FORBIDDEN when the permission is missing", async () => {
    authenticateRequest.mockResolvedValue({ ok: true, userId: "u1", sessionId: "s1" });
    loadCurrentUser.mockResolvedValue({ ok: true, permissions: ["dashboard:view"] });

    const result = await requirePermission(REQUEST, "user:manage");

    expect(result).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" });
  });

  it("returns the current user plus sessionId when the permission is held", async () => {
    authenticateRequest.mockResolvedValue({ ok: true, userId: "u1", sessionId: "s1" });
    loadCurrentUser.mockResolvedValue({ ok: true, permissions: ["user:manage"], user: { id: "u1" } });

    const result = await requirePermission(REQUEST, "user:manage");

    expect(result).toMatchObject({ ok: true, sessionId: "s1", user: { id: "u1" } });
  });
});
