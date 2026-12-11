import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/require-permission", () => ({ requirePermission: vi.fn() }));

import { GET as getPermissions } from "@/app/api/permissions/route";
import { GET as getRoles } from "@/app/api/roles/route";
import { GET as getRole } from "@/app/api/roles/[roleId]/route";
import { requirePermission } from "@/lib/auth/require-permission";
import { PERMISSION_DEFINITIONS } from "@/lib/permissions/catalog-definitions";

// Integration: real database (read-only), auth guard mocked. Run `npm run seed` first,
// then `npm run test:integration`.
const mocked = vi.mocked(requirePermission);
const req = () => new NextRequest("http://localhost/api/x");
const allow = () =>
  mocked.mockResolvedValue({ ok: true, user: { id: "integration-user" } } as never);
const callAll = async () => [
  await getPermissions(req()),
  await getRoles(req()),
  await getRole(req(), ctx("x")),
];
const ctx = (roleId: string) => ({ params: Promise.resolve({ roleId }) });

beforeEach(() => mocked.mockReset());

describe("authorization", () => {
  it("returns 401 / 403 from the shared guard on all three routes", async () => {
    mocked.mockResolvedValue({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID", message: "x" });
    for (const res of await callAll()) {
      expect(res.status).toBe(401);
    }
    mocked.mockResolvedValue({ ok: false, status: 403, code: "FORBIDDEN", message: "x" });
    for (const res of await callAll()) {
      expect(res.status).toBe(403);
    }
    expect(mocked).toHaveBeenCalledWith(expect.anything(), "user:manage");
  });
});

describe("PRM-01", () => {
  it("returns the grouped permission catalog", async () => {
    allow();
    const res = await getPermissions(req());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.meta.requestId).toMatch(/^req_/);
    const keys = body.data.modules.flatMap((m: { permissions: { key: string }[] }) =>
      m.permissions.map((p) => p.key)
    );
    expect(keys).toHaveLength(PERMISSION_DEFINITIONS.length);
    expect(new Set(keys).size).toBe(PERMISSION_DEFINITIONS.length);
  });
});

describe("ROL-01 / ROL-02", () => {
  it("lists the three system roles with default permissions and user counts", async () => {
    allow();
    const body = await (await getRoles(req())).json();
    const roles = Object.fromEntries(body.data.map((r: { name: string }) => [r.name, r]));
    expect(Object.keys(roles).sort()).toEqual(["Admin", "CEO", "Staff"]);
    expect(roles.Admin.permissions).toHaveLength(PERMISSION_DEFINITIONS.length);
    expect(roles.Staff.permissions).toHaveLength(6);
    expect(roles.CEO.permissions).toEqual(["analytics:view", "report:export", "report:view"]);
    expect(roles.CEO.experience).toBe("intelligence");
    expect(roles.Staff.isSystem).toBe(true);
    expect(typeof roles.Staff.userCount).toBe("number");
  });

  it("returns a role identical to its ROL-01 entry", async () => {
    allow();
    const list = (await (await getRoles(req())).json()).data;
    const res = await getRole(req(), ctx(list[0].id));
    expect(res.status).toBe(200);
    const { userCount: listedCount, ...listed } = list[0];
    const { userCount: detailCount, ...detail } = (await res.json()).data;
    // userCount is excluded: other suites create users concurrently between the two calls.
    expect(detail).toEqual(listed);
    expect(typeof detailCount).toBe(typeof listedCount);
  });

  it("422 for a malformed id, 404 for an unknown id", async () => {
    allow();
    expect((await getRole(req(), ctx("not-a-uuid"))).status).toBe(422);
    const res = await getRole(req(), ctx("00000000-0000-4000-8000-000000000000"));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("RESOURCE_NOT_FOUND");
  });
});
