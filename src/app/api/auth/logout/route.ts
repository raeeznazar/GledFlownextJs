import { NextRequest } from "next/server";

import { ok } from "@/lib/api-response";
import { LOGOUT_SUCCESS_MESSAGE, REFRESH_TOKEN_COOKIE_NAME } from "@/lib/auth/constants";
import { clearRefreshTokenCookie, getClientMetadata } from "@/lib/auth/session-response";
import { hashRefreshToken } from "@/lib/auth/session-token";
import { db } from "@/prisma/db";

export async function POST(req: NextRequest) {
  const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE_NAME)?.value;

  if (refreshToken) {
    const tokenHash = hashRefreshToken(refreshToken);
    const { ipAddress, userAgent } = getClientMetadata(req);

    await db.transaction(async (tx) => {
      const session = await tx.orm.public.Session.where({ tokenHash }).first();

      if (session && !session.revokedAt) {
        await tx.orm.public.Session.where({ id: session.id }).update({ revokedAt: new Date() });

        await tx.orm.public.AuditLog.create({
          userId: session.userId,
          action: "auth.logout",
          ipAddress,
          userAgent,
        });
      }
    });
  }

  const response = ok(null, LOGOUT_SUCCESS_MESSAGE);
  clearRefreshTokenCookie(response);

  return response;
}
