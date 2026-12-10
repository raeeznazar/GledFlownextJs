import { describe, expect, it } from "vitest";

import { hashPassword, isPasswordPolicyValid, verifyPassword } from "@/lib/auth/password";

describe("hashPassword / verifyPassword", () => {
  it("round-trips a password through argon2id", async () => {
    const hash = await hashPassword("correct-horse-battery-1");

    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(verifyPassword(hash, "correct-horse-battery-1")).resolves.toBe(true);
  });

  it("rejects the wrong password against a hash", async () => {
    const hash = await hashPassword("correct-horse-battery-1");

    await expect(verifyPassword(hash, "wrong-password-1")).resolves.toBe(false);
  });
});

describe("isPasswordPolicyValid", () => {
  it.each([
    ["short1", false],
    ["nodigitshere", false],
    ["12345678", false],
    ["a".repeat(129) + "1", false],
    ["validpass1", true],
    ["a".repeat(127) + "1", true],
  ])("isPasswordPolicyValid(%s) === %s", (password, expected) => {
    expect(isPasswordPolicyValid(password)).toBe(expected);
  });
});
