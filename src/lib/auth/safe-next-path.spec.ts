import { describe, expect, it } from "vitest";

import { safeNextPath } from "@/lib/auth/safe-next-path";

describe("safeNextPath", () => {
  it("keeps a same-origin path and its query", () => {
    expect(safeNextPath("/transactions?page=2")).toBe("/transactions?page=2");
  });

  it.each([
    null,
    undefined,
    "",
    "dashboard",
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "javascript:alert(1)",
  ])("falls back to the dashboard for %s", (raw) => {
    expect(safeNextPath(raw)).toBe("/dashboard");
  });

  it("does not bounce back to login or the root", () => {
    expect(safeNextPath("/login?next=/x")).toBe("/dashboard");
    expect(safeNextPath("/")).toBe("/dashboard");
    expect(safeNextPath("/login/")).toBe("/dashboard");
    expect(safeNextPath("/LOGIN")).toBe("/dashboard");
    expect(safeNextPath("/%6Cogin")).toBe("/dashboard");
  });
});
