import { describe, expect, it } from "vitest";

import { updateProfileSchema } from "@/lib/auth/profile-schema";

describe("updateProfileSchema", () => {
  it("accepts an email change together with the current password", () => {
    const parsed = updateProfileSchema.safeParse({
      email: "New@Example.test",
      currentPassword: "Passw0rd!x",
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.email).toBe("new@example.test");
  });

  it("rejects an empty current password and unknown keys", () => {
    expect(updateProfileSchema.safeParse({ currentPassword: "" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ role: "Admin" }).success).toBe(false);
  });
});
