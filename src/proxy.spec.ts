import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { SESSION_PRESENT_COOKIE_NAME } from "@/lib/auth/constants";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { config, proxy } from "@/proxy";

function makeRequest(path: string, withSession: boolean): NextRequest {
  const headers = withSession ? { cookie: `${SESSION_PRESENT_COOKIE_NAME}=1` } : undefined;
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

function locationOf(response: Response): string | null {
  return response.headers.get("location");
}

// Next compiles the matcher source into an anchored regex; mirror that here.
const matcher = new RegExp(`^${config.matcher[0]}$`);

describe("proxy", () => {
  it("redirects a signed-out dashboard request to login, keeping the target in next", () => {
    const response = proxy(makeRequest("/transactions?page=2", false));
    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe(
      "http://localhost:3000/login?next=%2Ftransactions%3Fpage%3D2",
    );
  });

  it("lets a request with the session marker through", () => {
    const response = proxy(makeRequest("/transactions", true));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(locationOf(response)).toBeNull();
  });

  it("ignores a lone refresh_token cookie (it is not visible to pages)", () => {
    const request = new NextRequest("http://localhost:3000/transactions", {
      headers: { cookie: "refresh_token=abc" },
    });
    expect(locationOf(proxy(request))).toContain("/login?next=");
  });

  it("always serves the login page, even with a session marker", () => {
    expect(locationOf(proxy(makeRequest("/login", false)))).toBeNull();
    expect(locationOf(proxy(makeRequest("/login", true)))).toBeNull();
  });

  it("sends / to the dashboard when signed in and to login otherwise", () => {
    expect(locationOf(proxy(makeRequest("/", true)))).toBe("http://localhost:3000/dashboard");
    expect(locationOf(proxy(makeRequest("/", false)))).toBe("http://localhost:3000/login");
  });

  it("guards a dotted page path and never turns a //host target into an open redirect", () => {
    const dotted = proxy(makeRequest("/customers/john.smith", false));
    expect(locationOf(dotted)).toContain("/login?next=%2Fcustomers%2Fjohn.smith");

    const evil = proxy(makeRequest("//evil.com", false));
    const next = new URL(locationOf(evil) ?? "").searchParams.get("next");
    expect(next).toBe("//evil.com");
    expect(safeNextPath(next)).toBe("/dashboard");
  });
});

describe("proxy matcher", () => {
  it.each(["/dashboard", "/customers/john.smith", "/login", "/", "/customers/a.b/edit"])(
    "runs the proxy for %s",
    (path) => {
      expect(matcher.test(path)).toBe(true);
    },
  );

  it.each([
    "/api/auth/login",
    "/api",
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/login/hero.jpg",
    "/favicon.ico",
    "/robots.txt",
  ])("skips %s", (path) => {
    expect(matcher.test(path)).toBe(false);
  });
});
