import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signAccessToken, verifyAccessToken } from "@/lib/auth/jwt";

describe("signAccessToken / verifyAccessToken", () => {
  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", "test-secret-at-least-32-bytes-long");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("round-trips the claims used to sign the token", async () => {
    const { token } = await signAccessToken({ userId: "user-1", sessionId: "session-1", permissionsVersion: 3 });

    const claims = await verifyAccessToken(token);

    expect(claims.sub).toBe("user-1");
    expect(claims.sid).toBe("session-1");
    expect(claims.pv).toBe(3);
  });

  it("rejects a token signed with a different secret", async () => {
    const { token } = await signAccessToken({ userId: "user-1", sessionId: "session-1", permissionsVersion: 1 });

    vi.stubEnv("JWT_SECRET", "a-completely-different-secret-value");

    await expect(verifyAccessToken(token)).rejects.toThrow();
  });

  it("rejects an expired token", async () => {
    vi.useFakeTimers();

    const { token } = await signAccessToken({ userId: "user-1", sessionId: "session-1", permissionsVersion: 1 });

    vi.advanceTimersByTime(16 * 60 * 1000);

    await expect(verifyAccessToken(token)).rejects.toMatchObject({ code: "ERR_JWT_EXPIRED" });
  });
});
