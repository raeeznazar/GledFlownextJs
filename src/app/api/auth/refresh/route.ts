import { and } from "@prisma/orm-postgres/orm-client";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api-response";
import {
  INACTIVE_ACCOUNT_MESSAGE,
  INVALID_REFRESH_TOKEN_MESSAGE,
  MISSING_REFRESH_TOKEN_MESSAGE,
  MISSING_ROLE_MESSAGE,
  REFRESH_SUCCESS_MESSAGE,
  REFRESH_TOKEN_COOKIE_NAME,
} from "@/lib/auth/constants";
import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import {
  clearRefreshTokenCookie,
  createAuthenticatedSessionResponse,
  getClientMetadata,
} from "@/lib/auth/session-response";
import { generateRefreshToken, hashRefreshToken } from "@/lib/auth/session-token";
import { db } from "@/prisma/db";

export async function POST(req: NextRequest) {
  const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE_NAME)?.value;

  if (!refreshToken) {
    return fail(MISSING_REFRESH_TOKEN_MESSAGE, 401);
  }

  const tokenHash = hashRefreshToken(refreshToken);
  const { ipAddress, userAgent } = getClientMetadata(req);
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const session = await tx.orm.public.Session.where({ tokenHash }).forUpdate().first();

    if (!session) {
      return { ok: false as const, status: 401 as const, message: INVALID_REFRESH_TOKEN_MESSAGE };
    }

    if (session.revokedAt) {
      // Reuse of a rotated/revoked token before expiry indicates potential theft; revoke the family.
      if (session.expiresAt > now) {
        await tx.orm.public.Session.where((s) =>
          and(s.familyId.eq(session.familyId), s.revokedAt.isNull()),
        ).updateAll({ revokedAt: now });

        await tx.orm.public.AuditLog.create({
          userId: session.userId,
          action: "auth.refresh_reuse_detected",
          entityType: "session",
          entityId: session.id,
          metadata: { familyId: session.familyId },
          ipAddress,
          userAgent,
        });
      }

      return { ok: false as const, status: 401 as const, message: INVALID_REFRESH_TOKEN_MESSAGE };
    }

    if (session.expiresAt <= now) {
      await tx.orm.public.Session.where({ id: session.id }).update({ revokedAt: now });
      return { ok: false as const, status: 401 as const, message: INVALID_REFRESH_TOKEN_MESSAGE };
    }

    const user = await tx.orm.public.User.where({ id: session.userId })
      .include("role", (role) => role.include("rolePermissions", (rp) => rp.include("permission")))
      .include("permissionOverrides", (po) => po.include("permission"))
      .first();

    if (!user) {
      return { ok: false as const, status: 401 as const, message: INVALID_REFRESH_TOKEN_MESSAGE };
    }

    if (user.status !== "active") {
      await tx.orm.public.Session.where((s) =>
        and(s.userId.eq(user.id), s.revokedAt.isNull()),
      ).updateAll({ revokedAt: now });

      return { ok: false as const, status: 403 as const, message: INACTIVE_ACCOUNT_MESSAGE };
    }

    if (!user.role) {
      return { ok: false as const, status: 500 as const, message: MISSING_ROLE_MESSAGE };
    }

    const { secret: refreshSecret, tokenHash: nextTokenHash } = generateRefreshToken();

    await tx.orm.public.Session.where({ id: session.id }).update({
      revokedAt: now,
      lastUsedAt: now,
    });

    const nextSession = await tx.orm.public.Session.create({
      userId: user.id,
      tokenHash: nextTokenHash,
      familyId: session.familyId,
      expiresAt: session.expiresAt,
    });

    await tx.orm.public.User.where({ id: user.id }).update({ lastActiveAt: now });

    await tx.orm.public.AuditLog.create({
      userId: user.id,
      action: "auth.refresh",
      entityType: "session",
      entityId: nextSession.id,
      ipAddress,
      userAgent,
    });

    return {
      ok: true as const,
      user,
      role: user.role,
      nextSession,
      refreshSecret,
    };
  });

  if (!result.ok) {
    const response = fail(result.message, result.status);
    if (result.status !== 500) {
      clearRefreshTokenCookie(response);
    }
    return response;
  }

  const permissions = resolveEffectivePermissionKeys(
    result.role.rolePermissions,
    result.user.permissionOverrides,
    result.role.experience,
  );
  const business = await db.orm.public.BusinessSettings.first();

  return createAuthenticatedSessionResponse({
    user: result.user,
    role: result.role,
    permissions,
    business,
    sessionId: result.nextSession.id,
    activeAt: now,
    refreshSecret: result.refreshSecret,
    refreshExpiresAt: result.nextSession.expiresAt,
    message: REFRESH_SUCCESS_MESSAGE,
  });
}
