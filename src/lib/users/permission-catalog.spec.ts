import { describe, expect, it } from "vitest";

import {
  computeOverrides,
  resolveDesiredPermissions,
  type PermissionCatalog,
  type PermissionRow,
} from "@/lib/users/permission-catalog";

function permission(key: string, operational: boolean, dependsOn: string[] = []): PermissionRow {
  return { key, operational, dependsOn } as unknown as PermissionRow;
}

function catalog(...permissions: PermissionRow[]): PermissionCatalog {
  return { byKey: new Map(permissions.map((p) => [p.key, p])) };
}

const BASE_CATALOG = catalog(
  permission("dashboard:view", true),
  permission("customer:view", true),
  permission("customer:create", true, ["customer:view"]),
  permission("transaction:view_own", true),
  permission("transaction:view_all", true),
  permission("transaction:create", true, ["transaction:view_own|transaction:view_all"]),
  permission("report:view", false),
  permission("report:export", false, ["report:view"])
);

describe("resolveDesiredPermissions", () => {
  it("rejects an unknown permission key", () => {
    const result = resolveDesiredPermissions(["not:real"], BASE_CATALOG, "operations");
    expect(result).toEqual({ ok: false, error: { code: "PERMISSION_UNKNOWN", keys: ["not:real"] } });
  });

  it("rejects an operational permission for an intelligence-experience role", () => {
    const result = resolveDesiredPermissions(["dashboard:view"], BASE_CATALOG, "intelligence");
    expect(result).toEqual({
      ok: false,
      error: { code: "PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE", keys: ["dashboard:view"] },
    });
  });

  it("allows an intelligence-only (non-operational) permission for an intelligence role", () => {
    const result = resolveDesiredPermissions(["report:view"], BASE_CATALOG, "intelligence");
    expect(result).toEqual({ ok: true, keys: ["report:view"] });
  });

  it("auto-adds a single missing dependency", () => {
    const result = resolveDesiredPermissions(["customer:create"], BASE_CATALOG, "operations");
    expect(result).toEqual({ ok: true, keys: ["customer:create", "customer:view"] });
  });

  it("does not duplicate a dependency already present", () => {
    const result = resolveDesiredPermissions(["customer:view", "customer:create"], BASE_CATALOG, "operations");
    expect(result).toEqual({ ok: true, keys: ["customer:create", "customer:view"] });
  });

  it("satisfies an OR-dependency without adding anything when one alternative is present", () => {
    const result = resolveDesiredPermissions(["transaction:create", "transaction:view_all"], BASE_CATALOG, "operations");
    expect(result).toEqual({ ok: true, keys: ["transaction:create", "transaction:view_all"] });
  });

  it("auto-adds the first alternative of an OR-dependency when neither is present", () => {
    const result = resolveDesiredPermissions(["transaction:create"], BASE_CATALOG, "operations");
    expect(result).toEqual({ ok: true, keys: ["transaction:create", "transaction:view_own"] });
  });

  it("chains dependencies transitively", () => {
    const result = resolveDesiredPermissions(["report:export"], BASE_CATALOG, "intelligence");
    expect(result).toEqual({ ok: true, keys: ["report:export", "report:view"] });
  });
});

describe("computeOverrides", () => {
  it("returns no overrides when the desired set equals the role defaults", () => {
    const roleDefaults = ["dashboard:view", "customer:view"];
    expect(computeOverrides(roleDefaults, roleDefaults)).toEqual({ granted: [], revoked: [] });
  });

  it("matches the spec's worked example", () => {
    const roleDefaults = [
      "dashboard:view",
      "transaction:view_own",
      "transaction:create",
      "customer:view",
      "customer:create",
    ];
    const desired = [
      "dashboard:view",
      "transaction:view_own",
      "transaction:create",
      "customer:view",
      "transaction:export",
    ];
    expect(computeOverrides(roleDefaults, desired)).toEqual({
      granted: ["transaction:export"],
      revoked: ["customer:create"],
    });
  });
});
