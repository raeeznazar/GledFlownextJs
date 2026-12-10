import { describe, expect, it } from "vitest";

import { isLastActiveHolderOfPermission } from "@/lib/users/admin-guard";

type TStubUser = {
  id: string;
  role: { experience: "operations" | "intelligence"; rolePermissions: { permission: { key: string; operational: boolean } }[] };
  permissionOverrides: { effect: "granted" | "revoked"; permission: { key: string; operational: boolean } }[];
};

const MANAGE = { key: "user:manage", operational: true };

function stubOrm(candidates: TStubUser[], permissionExists = true) {
  const chain = (rows: unknown[]) => {
    const query = { where: () => query, include: () => query, all: async () => rows, first: async () => rows[0] ?? null };
    return query;
  };
  return {
    public: {
      Permission: chain(permissionExists ? [{ id: "p1", key: "user:manage" }] : []),
      RolePermission: chain([{ roleId: "r1" }]),
      UserPermissionOverride: chain([]),
      User: chain(candidates),
    },
  } as never;
}

function admin(id: string, overrides: TStubUser["permissionOverrides"] = []): TStubUser {
  return { id, role: { experience: "operations", rolePermissions: [{ permission: MANAGE }] }, permissionOverrides: overrides };
}

describe("isLastActiveHolderOfPermission", () => {
  it("is true when the candidate is the only holder", async () => {
    expect(await isLastActiveHolderOfPermission(stubOrm([admin("a")]), "user:manage", "a")).toBe(true);
  });

  it("is false when another active user also holds the permission", async () => {
    expect(await isLastActiveHolderOfPermission(stubOrm([admin("a"), admin("b")]), "user:manage", "a")).toBe(false);
  });

  it("does not count a user whose copy of the permission is revoked", async () => {
    const revoked = admin("b", [{ effect: "revoked", permission: MANAGE }]);
    expect(await isLastActiveHolderOfPermission(stubOrm([admin("a"), revoked]), "user:manage", "a")).toBe(true);
  });

  it("is false when the sole holder is someone else", async () => {
    expect(await isLastActiveHolderOfPermission(stubOrm([admin("b")]), "user:manage", "a")).toBe(false);
  });

  it("is false when the permission is not in the catalog", async () => {
    expect(await isLastActiveHolderOfPermission(stubOrm([], false), "user:manage", "a")).toBe(false);
  });
});
