import { describe, expect, it } from "vitest";
import { holdsPermission } from "./has-permission";

const granted = new Set(["dashboard:view", "transaction:view_own"]);

describe("holdsPermission", () => {
  it("accepts a held key", () => {
    expect(holdsPermission("dashboard:view", granted)).toBe(true);
  });

  it("rejects a missing key", () => {
    expect(holdsPermission("analytics:view", granted)).toBe(false);
  });

  it("accepts `a|b` when either is held", () => {
    expect(holdsPermission("transaction:view_own|transaction:view_all", granted)).toBe(true);
    expect(holdsPermission("analytics:view|report:view", granted)).toBe(false);
  });
});
