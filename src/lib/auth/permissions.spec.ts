import { describe, expect, it } from "vitest";

import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";

function permission(key: string, operational: boolean) {
  return { key, operational };
}

describe("resolveEffectivePermissionKeys", () => {
  it("returns the role's permission keys, sorted", () => {
    const keys = resolveEffectivePermissionKeys(
      [{ permission: permission("orders.create", true) }, { permission: permission("orders.view", true) }],
      [],
      "operations"
    );

    expect(keys).toEqual(["orders.create", "orders.view"]);
  });

  it("adds a granted override to the role's permissions", () => {
    const keys = resolveEffectivePermissionKeys(
      [{ permission: permission("orders.view", true) }],
      [{ effect: "granted", permission: permission("reports.export", true) }],
      "operations"
    );

    expect(keys).toEqual(["orders.view", "reports.export"]);
  });

  it("removes a revoked override from the role's permissions", () => {
    const keys = resolveEffectivePermissionKeys(
      [{ permission: permission("orders.view", true) }, { permission: permission("orders.create", true) }],
      [{ effect: "revoked", permission: permission("orders.create", true) }],
      "operations"
    );

    expect(keys).toEqual(["orders.view"]);
  });

  it("strips operational role permissions for an intelligence-experience role", () => {
    const keys = resolveEffectivePermissionKeys(
      [{ permission: permission("orders.create", true) }, { permission: permission("reports.view", false) }],
      [],
      "intelligence"
    );

    expect(keys).toEqual(["reports.view"]);
  });

  it("never grants an operational permission to an intelligence-experience role, even via an explicit override", () => {
    const keys = resolveEffectivePermissionKeys(
      [],
      [{ effect: "granted", permission: permission("orders.create", true) }],
      "intelligence"
    );

    expect(keys).toEqual([]);
  });

  it("deduplicates a permission granted by both the role and an override", () => {
    const keys = resolveEffectivePermissionKeys(
      [{ permission: permission("orders.view", true) }],
      [{ effect: "granted", permission: permission("orders.view", true) }],
      "operations"
    );

    expect(keys).toEqual(["orders.view"]);
  });
});
