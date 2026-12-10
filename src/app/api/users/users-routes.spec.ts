import { beforeEach, describe, expect, it, vi } from "vitest";

const ADMIN_ID = "01a25fc0-0000-7000-8000-000000000001";
const OTHER_ID = "01a25fc0-0000-7000-8000-000000000002";
const ROLE_ID = "01a25fc0-0000-7000-8000-0000000000aa";

const requirePermission = vi.fn();
let userRow: Record<string, unknown> | null = null;

function chain(rows: () => unknown[]) {
  const query = {
    where: () => query,
    include: () => query,
    select: () => query,
    forUpdate: () => query,
    first: async () => rows()[0] ?? null,
    all: async () => rows(),
  };
  return query;
}

vi.mock("@/lib/auth/require-permission", () => ({ requirePermission }));
vi.mock("@/prisma/db", () => ({
  db: {
    orm: {
      public: {
        User: chain(() => (userRow ? [userRow] : [])),
        Role: chain(() => []),
        Permission: chain(() => []),
        RolePermission: chain(() => []),
        UserPermissionOverride: chain(() => []),
      },
    },
    transaction: vi.fn(),
  },
}));

const users = await import("@/app/api/users/route");
const detail = await import("@/app/api/users/[userId]/route");
const deactivate = await import("@/app/api/users/[userId]/deactivate/route");
const reactivate = await import("@/app/api/users/[userId]/reactivate/route");
const resetPassword = await import("@/app/api/users/[userId]/reset-password/route");
const permissions = await import("@/app/api/users/[userId]/permissions/route");

function request(body?: unknown, url = "http://localhost/api/users") {
  return {
    url,
    headers: new Headers(),
    json: async () => {
      if (body === undefined) throw new Error("no body");
      return body;
    },
  } as never;
}

const params = (userId: string) => ({ params: Promise.resolve({ userId }) });
const asAdmin = () =>
  requirePermission.mockResolvedValue({ ok: true, sessionId: "s1", user: { id: ADMIN_ID, name: "Admin" }, permissions: [] });

async function readBody(response: Response) {
  return (await response.json()) as { code?: string; errors?: Record<string, string[]> };
}

beforeEach(() => {
  requirePermission.mockReset();
  userRow = null;
});

describe("authorization (every endpoint)", () => {
  const forbidden = { ok: false, status: 403, code: "FORBIDDEN", message: "no" };
  const calls: Array<[string, () => Promise<Response>]> = [
    ["USR-01", () => users.GET(request())],
    ["USR-02", () => users.POST(request({}))],
    ["USR-03", () => detail.GET(request(), params(OTHER_ID))],
    ["USR-04", () => detail.PATCH(request({ name: "Abc" }), params(OTHER_ID))],
    ["USR-05", () => deactivate.POST(request({}), params(OTHER_ID))],
    ["USR-06", () => reactivate.POST(request(), params(OTHER_ID))],
    ["USR-07", () => resetPassword.POST(request({ temporaryPassword: "Temp1234" }), params(OTHER_ID))],
    ["USR-08", () => permissions.GET(request(), params(OTHER_ID))],
    ["USR-09", () => permissions.PUT(request({ permissions: [], permissionsVersion: 1 }), params(OTHER_ID))],
  ];

  it.each(calls)("%s returns 403 FORBIDDEN without user:manage", async (_id, call) => {
    requirePermission.mockResolvedValue(forbidden);
    const response = await call();
    expect(response.status).toBe(403);
    expect((await readBody(response)).code).toBe("FORBIDDEN");
  });

  it.each(calls)("%s returns 401 for a missing or invalid token", async (_id, call) => {
    requirePermission.mockResolvedValue({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID", message: "x" });
    expect((await call()).status).toBe(401);
  });
});

describe("path parameter validation", () => {
  it.each([
    ["USR-03", () => detail.GET(request(), params("not-a-uuid"))],
    ["USR-05", () => deactivate.POST(request({}), params("not-a-uuid"))],
    ["USR-08", () => permissions.GET(request(), params("not-a-uuid"))],
  ] as Array<[string, () => Promise<Response>]>)("%s returns 422 for a malformed userId", async (_id, call) => {
    asAdmin();
    const response = await call();
    expect(response.status).toBe(422);
    expect((await readBody(response)).errors?.userId).toEqual(["INVALID_FORMAT"]);
  });
});

describe("USR-01 query validation", () => {
  it.each(["sortBy=bogus", "limit=0", "limit=101", "page=0", "status=nope"])("rejects %s with 400", async (query) => {
    asAdmin();
    const response = await users.GET(request(undefined, `http://localhost/api/users?${query}`));
    expect(response.status).toBe(400);
    expect((await readBody(response)).code).toBe("BAD_REQUEST");
  });
});

describe("USR-02 body validation", () => {
  it("requires email or username", async () => {
    asAdmin();
    const response = await users.POST(request({ name: "Rahul", roleId: ROLE_ID, temporaryPassword: "Temp1234" }));
    expect(response.status).toBe(422);
    expect((await readBody(response)).errors?.username).toEqual(["REQUIRED_ONE_OF_EMAIL_USERNAME"]);
  });

  it("rejects a weak temporary password", async () => {
    asAdmin();
    const response = await users.POST(request({ name: "Rahul", username: "rahul", roleId: ROLE_ID, temporaryPassword: "weak" }));
    expect((await readBody(response)).errors?.temporaryPassword).toEqual(["TOO_WEAK"]);
  });

  it("rejects an oversized permissions array", async () => {
    asAdmin();
    const many = Array.from({ length: 101 }, (_unused, index) => `p:${index}`);
    const response = await users.POST(
      request({ name: "Rahul", username: "rahul", roleId: ROLE_ID, temporaryPassword: "Temp1234", permissions: many })
    );
    expect(response.status).toBe(422);
  });
});

describe("USR-04 identifier safety", () => {
  it("rejects clearing the only login identifier (would violate the DB CHECK)", async () => {
    asAdmin();
    userRow = { id: OTHER_ID, email: "a@example.com", username: null, roleId: ROLE_ID };
    const response = await detail.PATCH(request({ email: null }), params(OTHER_ID));
    expect(response.status).toBe(422);
    expect((await readBody(response)).errors?.email).toEqual(["REQUIRED_ONE_OF_EMAIL_USERNAME"]);
  });

  it("rejects an empty body and unknown fields", async () => {
    asAdmin();
    expect((await detail.PATCH(request({}), params(OTHER_ID))).status).toBe(422);
    expect((await detail.PATCH(request({ status: "inactive" }), params(OTHER_ID))).status).toBe(422);
  });

  it("returns 404 for an unknown user", async () => {
    asAdmin();
    expect((await detail.PATCH(request({ name: "Abc" }), params(OTHER_ID))).status).toBe(404);
  });
});

describe("self-action and state guards", () => {
  it("USR-05 blocks deactivating yourself", async () => {
    asAdmin();
    userRow = { id: ADMIN_ID, status: "active", roleId: ROLE_ID };
    const response = await deactivate.POST(request({}), params(ADMIN_ID));
    expect(response.status).toBe(409);
    expect((await readBody(response)).code).toBe("USER_CANNOT_DEACTIVATE_SELF");
  });

  it("USR-05 blocks deactivating an already-inactive user", async () => {
    asAdmin();
    userRow = { id: OTHER_ID, status: "inactive", roleId: ROLE_ID };
    expect((await readBody(await deactivate.POST(request({}), params(OTHER_ID)))).code).toBe("USER_ALREADY_INACTIVE");
  });

  it("USR-06 blocks reactivating an already-active user", async () => {
    asAdmin();
    userRow = { id: OTHER_ID, status: "active", roleId: ROLE_ID, role: { status: "active" } };
    expect((await readBody(await reactivate.POST(request(), params(OTHER_ID)))).code).toBe("USER_ALREADY_ACTIVE");
  });

  it("USR-06 refuses to reactivate when the role is inactive", async () => {
    asAdmin();
    userRow = { id: OTHER_ID, status: "inactive", roleId: ROLE_ID, role: { status: "inactive" } };
    const response = await reactivate.POST(request(), params(OTHER_ID));
    expect(response.status).toBe(422);
    expect((await readBody(response)).code).toBe("ROLE_INACTIVE");
  });

  it("USR-07 blocks resetting your own password", async () => {
    asAdmin();
    userRow = { id: ADMIN_ID };
    const response = await resetPassword.POST(request({ temporaryPassword: "Temp1234" }), params(ADMIN_ID));
    expect(response.status).toBe(409);
    expect((await readBody(response)).code).toBe("USER_USE_CHANGE_PASSWORD");
  });

  it("USR-07 rejects a weak temporary password", async () => {
    asAdmin();
    userRow = { id: OTHER_ID };
    const response = await resetPassword.POST(request({ temporaryPassword: "weak" }), params(OTHER_ID));
    expect((await readBody(response)).errors?.temporaryPassword).toEqual(["TOO_WEAK"]);
  });

  it("USR-09 rejects duplicate permission keys and a missing version", async () => {
    asAdmin();
    const duplicate = await permissions.PUT(request({ permissions: ["a:b", "a:b"], permissionsVersion: 1 }), params(OTHER_ID));
    expect(duplicate.status).toBe(422);
    const missing = await permissions.PUT(request({ permissions: [] }), params(OTHER_ID));
    expect(missing.status).toBe(422);
  });

  it("USR-09 returns 409 PERMISSIONS_VERSION_CONFLICT for a stale version", async () => {
    asAdmin();
    userRow = { id: OTHER_ID, permissionsVersion: 5, role: { experience: "operations", rolePermissions: [] }, permissionOverrides: [] };
    const response = await permissions.PUT(request({ permissions: [], permissionsVersion: 4 }), params(OTHER_ID));
    expect(response.status).toBe(409);
    expect((await readBody(response)).code).toBe("PERMISSIONS_VERSION_CONFLICT");
  });
});

// Keep last: it exhausts the shared in-memory limiter.
describe("rate limiting", () => {
  it("returns 429 after too many credential-setting calls", async () => {
    asAdmin();
    let last = 0;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      last = (await users.POST(request({}))).status;
    }
    expect(last).toBe(429);
  });
});
