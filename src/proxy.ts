import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { SESSION_PRESENT_COOKIE_NAME } from "@/lib/auth/constants";
import { DEFAULT_POST_LOGIN_PATH, LOGIN_PATH } from "@/lib/auth/safe-next-path";

/**
 * Server-side pre-filter for page requests. It only checks that the `session_present` marker
 * cookie is set (the refresh token is scoped to /api/auth and invisible here): it does not
 * validate it. Real authorization stays in `handleRoute` (API) and `RequireAuth` (UI), so a
 * forged cookie reaches the page shell but never any data.
 *
 * `/login` is deliberately not redirected away when a cookie exists: a stale cookie would
 * otherwise loop with `RequireAuth` (dashboard -> login -> dashboard).
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_PRESENT_COOKIE_NAME);

  if (pathname === LOGIN_PATH) return NextResponse.next();

  if (pathname === "/") {
    return redirectTo(request, hasSession ? DEFAULT_POST_LOGIN_PATH : LOGIN_PATH);
  }

  if (!hasSession) {
    const loginUrl = new URL(LOGIN_PATH, request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

function redirectTo(request: NextRequest, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, request.url));
}

export const config = {
  // Skip API routes (they authorize themselves), Next internals and static assets by known
  // extension (public files such as /login/*.jpg). A dotted page path such as
  // /customers/john.smith is NOT exempt and still goes through the proxy.
  matcher: [
    "/((?!api(?:/|$)|_next/static|_next/image|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|css|js|map|txt|xml|woff2?|ttf)$).*)",
  ],
};
