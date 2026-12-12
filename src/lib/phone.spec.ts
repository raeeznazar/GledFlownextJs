import { describe, expect, it } from "vitest";
import { isValidPhone } from "./phone";

describe("isValidPhone", () => {
  it.each(["+918086666448", "+91 80866 66448", "8086666448", "+14155552671", "+442071838750"])(
    "accepts %s",
    (value) => {
      expect(isValidPhone(value)).toBe(true);
    },
  );

  it.each(["", "   ", "+91", "+91 12345", "+9180866664", "abc", "+999123456789", "12345"])(
    "rejects %s",
    (value) => {
      expect(isValidPhone(value)).toBe(false);
    },
  );
});
