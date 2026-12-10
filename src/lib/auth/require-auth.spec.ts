import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signAccessToken } from "@/lib/auth/jwt";
import { authenticateRequest } from "@/lib/auth/require-auth";

function requestWithAuthHeader(authorization?: string): NextRequest {
  return { headers: new Headers(authorization ? { authorization } : {}) } as unknown as NextRequest;
}

describe("authenticateRequest", () => {
  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", "test-secret-at-least-32-bytes-long");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("fails with AUTH_TOKEN_INVALID when no Authorization header is present", async () => {
    const result = await authenticateRequest(requestWithAuthHeader());

    expect(result).toMatchObject({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID" });
  });

  it("fails with AUTH_TOKEN_INVALID when the scheme is not Bearer", async () => {
    const result = await authenticateRequest(requestWithAuthHeader("Basic abc123"));

    expect(result).toMatchObject({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID" });
  });

  it("fails with AUTH_TOKEN_INVALID for a malformed token", async () => {
    const result = await authenticateRequest(requestWithAuthHeader("Bearer not-a-real-token"));

    expect(result).toMatchObject({ ok: false, status: 401, code: "AUTH_TOKEN_INVALID" });
  });

  it("succeeds and extracts userId/sessionId for a valid token", async () => {
    const { token } = await signAccessToken({ userId: "user-1", sessionId: "session-1", permissionsVersion: 1 });

    const result = await authenticateRequest(requestWithAuthHeader(`Bearer ${token}`));

    expect(result).toMatchObject({ ok: true, userId: "user-1", sessionId: "session-1" });
  });

  it("fails with AUTH_TOKEN_EXPIRED for an expired token", async () => {
    vi.useFakeTimers();

    const { token } = await signAccessToken({ userId: "user-1", sessionId: "session-1", permissionsVersion: 1 });
    vi.advanceTimersByTime(16 * 60 * 1000);

    const result = await authenticateRequest(requestWithAuthHeader(`Bearer ${token}`));

    expect(result).toMatchObject({ ok: false, status: 401, code: "AUTH_TOKEN_EXPIRED" });
  });
});
