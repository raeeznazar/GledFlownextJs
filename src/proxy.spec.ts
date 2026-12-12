import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { REFRESH_TOKEN_COOKIE_NAME } from "@/lib/auth/constants";
import { proxy } from "@/proxy";

function makeRequest(path: string, withSession: boolean): NextRequest {
  const headers = withSession ? { cookie: `${REFRESH_TOKEN_COOKIE_NAME}=abc` } : undefined;
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

function locationOf(response: Response): string | null {
  return response.headers.get("location");
}

describe("proxy", () => {
  it("redirects a signed-out dashboard request to login, keeping the target in next", () => {
    const response = proxy(makeRequest("/transactions?page=2", false));
    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe(
      "http://localhost:3000/login?next=%2Ftransactions%3Fpage%3D2",
    );
  });

  it("lets a request with a session cookie through", () => {
    const response = proxy(makeRequest("/transactions", true));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(locationOf(response)).toBeNull();
  });

  it("always serves the login page, even with a session cookie", () => {
    expect(locationOf(proxy(makeRequest("/login", false)))).toBeNull();
    expect(locationOf(proxy(makeRequest("/login", true)))).toBeNull();
  });

  it("sends / to the dashboard when signed in and to login otherwise", () => {
    expect(locationOf(proxy(makeRequest("/", true)))).toBe("http://localhost:3000/dashboard");
    expect(locationOf(proxy(makeRequest("/", false)))).toBe("http://localhost:3000/login");
  });
});
