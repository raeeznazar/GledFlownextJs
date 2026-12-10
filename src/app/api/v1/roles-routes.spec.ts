import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/require-permission", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/permissions/catalog-rate-limit", () => ({
  catalogReadRateLimiter: { isLimited: vi.fn(), recordFailure: vi.fn(), reset: vi.fn() },
}));
vi.mock("@/lib/permissions/catalog-service", () => ({ loadPermissionModules: vi.fn() }));
vi.mock("@/lib/permissions/role-response", () => ({ listRoles: vi.fn(), getRole: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

import { GET as getPermissions } from "@/app/api/v1/permissions/route";
import { GET as getRoles } from "@/app/api/v1/roles/route";
import { GET as getRole } from "@/app/api/v1/roles/[roleId]/route";
import { requirePermission } from "@/lib/auth/require-permission";
import { catalogReadRateLimiter } from "@/lib/permissions/catalog-rate-limit";
import { loadPermissionModules } from "@/lib/permissions/catalog-service";
import { getRole as loadRole, listRoles } from "@/lib/permissions/role-response";

const ROLE_ID = "0192aaaa-0000-7000-8000-000000000001";
const role = {
  id: ROLE_ID,
  name: "Staff",
  description: "Records daily transactions",
  experience: "operations" as const,
  isSystem: true,
  status: "active" as const,
  permissions: ["dashboard:view"],
  userCount: 4,
};

const request = (): NextRequest => new NextRequest("http://localhost/api/v1/x");
const context = (roleId: string): { params: Promise<{ roleId: string }> } => ({
  params: Promise.resolve({ roleId }),
});
const routes: [string, () => Promise<Response>][] = [
  ["PRM-01", () => getPermissions(request())],
  ["ROL-01", () => getRoles(request())],
  ["ROL-02", () => getRole(request(), context(ROLE_ID))],
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requirePermission).mockResolvedValue({ ok: true, user: { id: "user-1" } } as never);
  vi.mocked(catalogReadRateLimiter.isLimited).mockReturnValue(false);
  vi.mocked(loadPermissionModules).mockResolvedValue([]);
  vi.mocked(listRoles).mockResolvedValue([role]);
  vi.mocked(loadRole).mockResolvedValue(role);
});

describe.each(routes)("%s guard", (_name, call) => {
  it("requires the user:manage permission", async () => {
    await call();
    expect(requirePermission).toHaveBeenCalledWith(expect.anything(), "user:manage");
  });

  it("returns 401 for an unauthenticated request", async () => {
    vi.mocked(requirePermission).mockResolvedValue({
      ok: false,
      status: 401,
      code: "AUTH_TOKEN_INVALID",
      message: "invalid",
    });
    expect((await call()).status).toBe(401);
  });

  it("returns 403 without the permission", async () => {
    vi.mocked(requirePermission).mockResolvedValue({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "forbidden",
    });
    expect((await call()).status).toBe(403);
  });

  it("returns 429 when rate limited", async () => {
    vi.mocked(catalogReadRateLimiter.isLimited).mockReturnValue(true);
    expect((await call()).status).toBe(429);
  });

  it("returns a generic 500 without leaking the internal error", async () => {
    vi.mocked(loadPermissionModules).mockRejectedValue(new Error("pg: relation secret_table"));
    vi.mocked(listRoles).mockRejectedValue(new Error("pg: relation secret_table"));
    vi.mocked(loadRole).mockRejectedValue(new Error("pg: relation secret_table"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret_table");
  });
});

describe("PRM-01", () => {
  it("wraps the grouped catalog in data.modules with a request id", async () => {
    const body = await (await getPermissions(request())).json();
    expect(body.data).toEqual({ modules: [] });
    expect(body.meta.requestId).toMatch(/^req_/);
  });
});

describe("ROL-01", () => {
  it("returns the roles from the service", async () => {
    const body = await (await getRoles(request())).json();
    expect(body.data).toEqual([role]);
  });
});

describe("ROL-02", () => {
  it("returns the role", async () => {
    const res = await getRole(request(), context(ROLE_ID));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(role);
  });

  it("returns 422 for a malformed id without querying", async () => {
    const res = await getRole(request(), context("not-a-uuid"));
    expect(res.status).toBe(422);
    expect(loadRole).not.toHaveBeenCalled();
  });

  it("returns 404 RESOURCE_NOT_FOUND for an unknown role", async () => {
    vi.mocked(loadRole).mockResolvedValue(null);
    const res = await getRole(request(), context(ROLE_ID));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("RESOURCE_NOT_FOUND");
  });
});
