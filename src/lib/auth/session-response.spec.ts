import { NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { clearRefreshTokenCookie, setRefreshTokenCookie } from "@/lib/auth/session-response";

const EXPIRES = new Date("2030-01-02T03:04:05Z");

function cookiesOf(response: NextResponse): string[] {
  return response.headers.getSetCookie();
}

function find(cookies: string[], name: string, path: string): string | undefined {
  return cookies.find((c) => c.startsWith(`${name}=`) && c.includes(`Path=${path};`));
}

describe("auth cookies", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sets the refresh token on /api/auth and a presence marker on /", () => {
    const response = NextResponse.json({});
    setRefreshTokenCookie(response, "secret", EXPIRES);
    const cookies = cookiesOf(response);

    const refresh = find(cookies, "refresh_token", "/api/auth");
    expect(refresh).toContain("refresh_token=secret;");
    expect(refresh).toContain("Expires=Wed, 02 Jan 2030 03:04:05 GMT");
    expect(refresh).toContain("HttpOnly");
    expect(refresh).toContain("SameSite=Lax");

    const marker = find(cookies, "session_present", "/");
    expect(marker).toContain("session_present=1;");
    expect(marker).toContain("Expires=Wed, 02 Jan 2030 03:04:05 GMT");
    expect(marker).toContain("HttpOnly");
    expect(marker).toContain("SameSite=Lax");
  });

  it("expires the legacy refresh cookie that lived at /", () => {
    const response = NextResponse.json({});
    setRefreshTokenCookie(response, "secret", EXPIRES);
    const legacy = find(cookiesOf(response), "refresh_token", "/");
    expect(legacy).toContain("refresh_token=;");
    expect(legacy).toContain("Max-Age=0");
  });

  it("clears the refresh token, the legacy cookie and the marker", () => {
    const response = NextResponse.json({});
    clearRefreshTokenCookie(response);
    const cookies = cookiesOf(response);
    expect(cookies).toHaveLength(3);
    for (const cookie of cookies) {
      expect(cookie).toContain("Max-Age=0");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Lax");
    }
    expect(find(cookies, "refresh_token", "/api/auth")).toBeDefined();
    expect(find(cookies, "refresh_token", "/")).toBeDefined();
    expect(find(cookies, "session_present", "/")).toBeDefined();
  });

  it("marks every cookie Secure in production only", () => {
    vi.stubEnv("NODE_ENV", "production");
    const secure = NextResponse.json({});
    setRefreshTokenCookie(secure, "secret", EXPIRES);
    expect(cookiesOf(secure).every((c) => c.includes("Secure"))).toBe(true);

    vi.stubEnv("NODE_ENV", "test");
    const plain = NextResponse.json({});
    setRefreshTokenCookie(plain, "secret", EXPIRES);
    expect(cookiesOf(plain).some((c) => c.includes("Secure"))).toBe(false);
  });
});
