import { describe, expect, it } from "vitest";
import { generateTemporaryPassword } from "./temporary-password";

describe("generateTemporaryPassword", () => {
  it("meets the server policy every time (length, a letter and a digit)", () => {
    for (let i = 0; i < 200; i += 1) {
      const password = generateTemporaryPassword();
      expect(password).toHaveLength(12);
      expect(password).toMatch(/[A-Za-z]/);
      expect(password).toMatch(/[0-9]/);
    }
  });

  it("never uses look-alike characters", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateTemporaryPassword()).not.toMatch(/[O0Il1]/);
    }
  });

  it("never goes below the minimum length", () => {
    expect(generateTemporaryPassword(3)).toHaveLength(8);
  });

  it("returns a different password each call", () => {
    expect(generateTemporaryPassword()).not.toBe(generateTemporaryPassword());
  });
});
