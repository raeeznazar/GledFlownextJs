import { describe, expect, it } from "vitest";

import { normalizePhoneToE164 } from "@/lib/users/phone";

describe("normalizePhoneToE164", () => {
  it("prefixes a bare 10-digit number with +91", () => {
    expect(normalizePhoneToE164("9847000000")).toBe("+919847000000");
  });

  it("accepts an already-E.164 number unchanged", () => {
    expect(normalizePhoneToE164("+14155552671")).toBe("+14155552671");
  });

  it("strips spaces, dashes, and parens before checking", () => {
    expect(normalizePhoneToE164("+1 (415) 555-2671")).toBe("+14155552671");
    expect(normalizePhoneToE164("98470 00000")).toBe("+919847000000");
  });

  it("rejects a number that is too short", () => {
    expect(normalizePhoneToE164("12345")).toBeNull();
  });

  it("rejects a bad E.164 format", () => {
    expect(normalizePhoneToE164("+0123")).toBeNull();
    expect(normalizePhoneToE164("not-a-phone")).toBeNull();
  });
});
