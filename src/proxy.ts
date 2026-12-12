import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { REFRESH_TOKEN_COOKIE_NAME } from "@/lib/auth/constants";
import { DEFAULT_POST_LOGIN_PATH } from "@/lib/auth/safe-next-path";

const LOGIN_PATH = "/login";

/**
 * Server-side pre-filter for page requests. It only checks that a session cookie is present:
 * it does not validate it. Real authorization stays in `handleRoute` (API) and `RequireAuth` (UI),
 * so a forged cookie reaches the page shell but never any data.
 *
 * `/login` is deliberately not redirected away when a cookie exists: a stale cookie would
 * otherwise loop with `RequireAuth` (dashboard -> login -> dashboard).
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const hasSession = request.cookies.has(REFRESH_TOKEN_COOKIE_NAME);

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
  // Skip API routes (they authorize themselves), Next internals and any file with an extension
  // (public assets such as /login/*.jpg).
  matcher: ["/((?!api|_next/static|_next/image|.*\\..*).*)"],
};
