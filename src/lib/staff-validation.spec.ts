import { describe, expect, it } from "vitest";
import { emailError, fullNameError, usernameError } from "./staff-validation";

describe("emailError", () => {
  it("accepts blank and well-formed emails", () => {
    expect(emailError("")).toBeNull();
    expect(emailError(" raeez@gmail.com ")).toBeNull();
  });
  it.each(["raeeznazargmail.com", "a@b", "a@b.c", "a b@c.com", "@c.com"])("rejects %s", (v) => {
    expect(emailError(v)).not.toBeNull();
  });
});

describe("usernameError", () => {
  it("accepts blank and up to 50 allowed characters", () => {
    expect(usernameError("")).toBeNull();
    expect(usernameError("rahul.k_1-x")).toBeNull();
    expect(usernameError("a".repeat(50))).toBeNull();
  });
  it("rejects too short, too long and disallowed characters", () => {
    expect(usernameError("ab")).toMatch(/at least 3/);
    expect(usernameError("a".repeat(51))).toMatch(/at most 50/);
    expect(usernameError("rahul kumar")).toMatch(/letters, numbers/);
  });
});

describe("fullNameError", () => {
  it("requires 2 to 100 characters", () => {
    expect(fullNameError("A")).toMatch(/at least 2/);
    expect(fullNameError("Rahul")).toBeNull();
    expect(fullNameError("a".repeat(100))).toBeNull();
    expect(fullNameError("a".repeat(101))).toMatch(/at most 100/);
  });
});
