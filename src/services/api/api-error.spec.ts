import { describe, expect, it } from "vitest";
import { ApiRequestError, isPermissionDenied } from "./api-error";

describe("isPermissionDenied", () => {
  it("matches the PERMISSION_DENIED code", () => {
    expect(isPermissionDenied(new ApiRequestError("no", { code: "PERMISSION_DENIED" }))).toBe(true);
  });

  it("matches a 403 status", () => {
    expect(isPermissionDenied(new ApiRequestError("no", { status: 403 }))).toBe(true);
  });

  it("ignores other failures", () => {
    expect(isPermissionDenied(new ApiRequestError("boom", { code: "INTERNAL_ERROR", status: 500 }))).toBe(false);
    expect(isPermissionDenied(new Error("PERMISSION_DENIED"))).toBe(false);
    expect(isPermissionDenied(null)).toBe(false);
  });
});
