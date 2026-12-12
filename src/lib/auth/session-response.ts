import type { NextRequest, NextResponse } from "next/server";
import type { Scalars } from "@prisma/orm-postgres/family-contract/types";

import { ok } from "@/lib/api-response";
import { mapBusinessToResponse } from "@/lib/auth/business-response";
import {
  LEGACY_REFRESH_TOKEN_COOKIE_PATH,
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_PATH,
  SESSION_PRESENT_COOKIE_NAME,
  SESSION_PRESENT_COOKIE_PATH,
  SESSION_PRESENT_COOKIE_VALUE,
} from "@/lib/auth/constants";
import { signAccessToken } from "@/lib/auth/jwt";
import type { Models } from "@/prisma/contract";

type UserRow = Scalars<Models.public_User>;
type RoleRow = Scalars<Models.public_Role>;
type BusinessRow = Scalars<Models.public_BusinessSettings>;

export function getClientMetadata(req: NextRequest) {
  const ipAddress = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const userAgent = req.headers.get("user-agent");
  return { ipAddress, userAgent };
}

type CookieOptions = { httpOnly: true; sameSite: "Lax"; secure: boolean };

// One options object for every auth cookie so HttpOnly/SameSite/Secure never drift apart.
function cookieOptions(): CookieOptions {
  return { httpOnly: true, sameSite: "Lax", secure: process.env.NODE_ENV === "production" };
}

function serializeCookie(name: string, value: string, path: string, expiresAt: Date | null): string {
  const { httpOnly, sameSite, secure } = cookieOptions();
  const parts = [`${name}=${value}`, `Path=${path}`];
  // A null expiry deletes the cookie.
  parts.push(
    expiresAt
      ? `Expires=${expiresAt.toUTCString()}`
      : "Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0",
  );
  if (httpOnly) parts.push("HttpOnly");
  parts.push(`SameSite=${sameSite}`);
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

// Several Set-Cookie headers can share a name (different paths), which `response.cookies`
// would collapse, so every cookie is appended as a raw header.
function appendCookies(response: NextResponse, cookies: string[]): void {
  for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
}

export function setRefreshTokenCookie(response: NextResponse, refreshSecret: string, expiresAt: Date) {
  appendCookies(response, [
    serializeCookie(REFRESH_TOKEN_COOKIE_NAME, "", LEGACY_REFRESH_TOKEN_COOKIE_PATH, null),
    serializeCookie(REFRESH_TOKEN_COOKIE_NAME, refreshSecret, REFRESH_TOKEN_COOKIE_PATH, expiresAt),
    serializeCookie(
      SESSION_PRESENT_COOKIE_NAME,
      SESSION_PRESENT_COOKIE_VALUE,
      SESSION_PRESENT_COOKIE_PATH,
      expiresAt,
    ),
  ]);
}

export function clearRefreshTokenCookie(response: NextResponse) {
  appendCookies(response, [
    serializeCookie(REFRESH_TOKEN_COOKIE_NAME, "", LEGACY_REFRESH_TOKEN_COOKIE_PATH, null),
    serializeCookie(REFRESH_TOKEN_COOKIE_NAME, "", REFRESH_TOKEN_COOKIE_PATH, null),
    serializeCookie(SESSION_PRESENT_COOKIE_NAME, "", SESSION_PRESENT_COOKIE_PATH, null),
  ]);
}

export async function createAuthenticatedSessionResponse(params: {
  user: UserRow;
  role: RoleRow;
  permissions: string[];
  business: BusinessRow | null;
  sessionId: string;
  activeAt: Date;
  refreshSecret: string;
  refreshExpiresAt: Date;
  message: string;
}) {
  const { user, role, permissions, business, sessionId, activeAt, refreshSecret, refreshExpiresAt, message } = params;

  const { token: accessToken, expiresAt: accessTokenExpiresAt } = await signAccessToken({
    userId: user.id,
    sessionId,
    permissionsVersion: user.permissionsVersion,
  });

  const response = ok(
    {
      accessToken,
      accessTokenExpiresAt: accessTokenExpiresAt.toISOString(),
      me: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          username: user.username,
          phone: user.phone,
          status: user.status,
          mustChangePassword: user.mustChangePassword,
          lastActiveAt: activeAt.toISOString(),
          createdAt: user.createdAt,
        },
        role: {
          id: role.id,
          name: role.name,
          description: role.description,
          experience: role.experience,
          status: role.status,
        },
        permissions,
        permissionsVersion: user.permissionsVersion,
        business: mapBusinessToResponse(business),
      },
    },
    message,
  );

  setRefreshTokenCookie(response, refreshSecret, refreshExpiresAt);

  return response;
}
