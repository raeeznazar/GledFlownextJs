import { describe, expect, it } from "vitest";

import { escapeForIlikeExactMatch } from "@/lib/auth/identifier";

describe("escapeForIlikeExactMatch", () => {
  it("leaves a plain identifier unchanged", () => {
    expect(escapeForIlikeExactMatch("jane.doe@example.com")).toBe("jane.doe@example.com");
  });

  it("escapes ILIKE wildcards so they are matched literally", () => {
    expect(escapeForIlikeExactMatch("100%_sure")).toBe("100\\%\\_sure");
  });

  it("escapes a literal backslash before escaping wildcards it introduces", () => {
    expect(escapeForIlikeExactMatch("back\\slash")).toBe("back\\\\slash");
  });
});
