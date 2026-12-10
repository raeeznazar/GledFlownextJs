import { describe, expect, it } from "vitest";

import { detectUniqueViolation } from "@/lib/users/unique-violation";

describe("detectUniqueViolation", () => {
  it("identifies the email index", () => {
    const error = { code: "23505", message: 'duplicate key value violates unique constraint "users_email_lower_unique"' };
    expect(detectUniqueViolation(error)).toBe("email");
  });

  it("identifies the username index through a wrapped cause", () => {
    const error = new Error("query failed", {
      cause: { code: "23505", constraint: "users_username_lower_unique" },
    });
    expect(detectUniqueViolation(error)).toBe("username");
  });

  it("returns null for unrelated errors", () => {
    expect(detectUniqueViolation(new Error("connection reset"))).toBeNull();
    expect(detectUniqueViolation(null)).toBeNull();
  });
});
