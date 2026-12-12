import type { NextRequest, NextResponse } from "next/server";
import type { Scalars } from "@prisma/orm-postgres/family-contract/types";

import { ok } from "@/lib/api-response";
import { mapBusinessToResponse } from "@/lib/auth/business-response";
import {
  LEGACY_REFRESH_TOKEN_COOKIE_PATH,
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_PATH,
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

// A second Set-Cookie with the same name would overwrite the first in `response.cookies`,
// so the legacy-path expiry is appended as a raw header.
function expireLegacyRefreshTokenCookie(response: NextResponse) {
  response.headers.append(
    "Set-Cookie",
    `${REFRESH_TOKEN_COOKIE_NAME}=; Path=${LEGACY_REFRESH_TOKEN_COOKIE_PATH}; Max-Age=0; HttpOnly; SameSite=Lax`,
  );
}

export function setRefreshTokenCookie(response: NextResponse, refreshSecret: string, expiresAt: Date) {
  expireLegacyRefreshTokenCookie(response);
  response.cookies.set(REFRESH_TOKEN_COOKIE_NAME, refreshSecret, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: REFRESH_TOKEN_COOKIE_PATH,
    expires: expiresAt,
  });
}

export function clearRefreshTokenCookie(response: NextResponse) {
  expireLegacyRefreshTokenCookie(response);
  response.cookies.delete({
    name: REFRESH_TOKEN_COOKIE_NAME,
    path: REFRESH_TOKEN_COOKIE_PATH,
  });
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
