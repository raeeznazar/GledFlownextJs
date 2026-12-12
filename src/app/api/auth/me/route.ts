import { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api-response";
import {
  AUTH_TOKEN_INVALID_CODE,
  AUTH_TOKEN_INVALID_MESSAGE,
  CHANGE_PASSWORD_MAX_ATTEMPTS,
  CHANGE_PASSWORD_WINDOW_MS,
  CURRENT_USER_SUCCESS_MESSAGE,
  PROFILE_UPDATE_SUCCESS_MESSAGE,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  USER_EMAIL_TAKEN_CODE,
  USER_EMAIL_TAKEN_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { escapeForIlikeExactMatch } from "@/lib/auth/identifier";
import { loadCurrentUser } from "@/lib/auth/current-user";
import { mapCurrentUserToResponse } from "@/lib/auth/me-response";
import { verifyPassword } from "@/lib/auth/password";
import { updateProfileSchema } from "@/lib/auth/profile-schema";
import { createRateLimiter } from "@/lib/auth/rate-limit";
import { authenticateRequest } from "@/lib/auth/require-auth";
import { getClientMetadata } from "@/lib/auth/session-response";
import { normalizePhoneToE164 } from "@/lib/users/phone";
import { hasLoginIdentifier, LOGIN_IDENTIFIER_REQUIRED_ERRORS } from "@/lib/users/schemas";
import { detectUniqueViolation } from "@/lib/users/unique-violation";
import { db } from "@/prisma/db";

const profileRateLimiter = createRateLimiter({
  maxAttempts: CHANGE_PASSWORD_MAX_ATTEMPTS,
  windowMs: CHANGE_PASSWORD_WINDOW_MS,
});

// Returns the authenticated user's profile, role, effective permissions, and business context.
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const current = await loadCurrentUser(auth.userId, auth.sessionId);
  if (!current.ok) {
    return fail(current.message, current.status, undefined, current.code);
  }

  const data = mapCurrentUserToResponse(current);
  const response = ok(data, CURRENT_USER_SUCCESS_MESSAGE);
  response.headers.set("X-Permissions-Version", String(current.user.permissionsVersion));

  return response;
}

// Updates the authenticated user's own name, phone and/or email (a user keeps at least one of
// email and username). Changing the email requires `currentPassword`.
export async function PATCH(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const body = await req.json().catch(() => null);
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    const flat = parsed.error.flatten();
    const errors: Record<string, string[]> = { ...flat.fieldErrors };
    if (flat.formErrors.length > 0) {
      errors.body = flat.formErrors;
    }
    return fail(VALIDATION_FAILED_MESSAGE, 422, errors, VALIDATION_FAILED_CODE);
  }

  const { currentPassword, ...profile } = parsed.data;
  const fields = Object.keys(profile) as Array<keyof typeof profile>;
  if (fields.length === 0) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { body: ["AT_LEAST_ONE_FIELD_REQUIRED"] }, VALIDATION_FAILED_CODE);
  }

  let phone: string | null | undefined;
  if (profile.phone !== undefined) {
    phone = profile.phone === null ? null : normalizePhoneToE164(profile.phone);
    if (phone === null && profile.phone !== null) {
      return fail(VALIDATION_FAILED_MESSAGE, 422, { phone: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
    }
  }
  const changes = {
    ...profile,
    ...(phone !== undefined ? { phone } : {}),
  };

  // Changing the login email is a credential change: throttle wrong-password guesses per user.
  if ("email" in changes && profileRateLimiter.isLimited(auth.userId)) {
    return fail(RATE_LIMITED_MESSAGE, 429, undefined, RATE_LIMITED_CODE);
  }

  const { ipAddress, userAgent } = getClientMetadata(req);

  const result = await db.transaction(async (tx) => {
    const now = new Date();

    // Mirrors the session + active-user check every other authenticated, mutating
    // route in this project uses (see session-guard.ts / current-user.ts): a missing
    // session, a revoked one, or an inactive/missing user all collapse to the same
    // 401 AUTH_TOKEN_INVALID, not a separate 403/404.
    const session = await tx.orm.public.Session.where({ id: auth.sessionId }).first();
    if (!session || session.userId !== auth.userId || session.revokedAt || session.expiresAt <= now) {
      return { ok: false as const };
    }

    const user = await tx.orm.public.User.where({ id: auth.userId }).forUpdate().first();
    if (!user || user.status !== "active") {
      return { ok: false as const };
    }

    const nextEmail = "email" in changes ? (changes.email ?? null) : user.email;
    if (!hasLoginIdentifier(nextEmail, user.username)) {
      return { ok: false as const, fieldErrors: LOGIN_IDENTIFIER_REQUIRED_ERRORS };
    }

    const emailChanged = "email" in changes && (changes.email ?? null) !== user.email;
    if (emailChanged) {
      if (!currentPassword) {
        return { ok: false as const, fieldErrors: { currentPassword: ["REQUIRED"] } };
      }
      if (!(await verifyPassword(user.passwordHash, currentPassword))) {
        return { ok: false as const, wrongPassword: true };
      }
    }
    if (changes.email) {
      const requested = changes.email;
      const existing = await tx.orm.public.User.where((u) =>
        u.email.ilike(escapeForIlikeExactMatch(requested))
      ).first();
      if (existing && existing.id !== user.id) {
        return { ok: false as const, emailTaken: true };
      }
    }

    const updated = await tx.orm.public.User.where({ id: user.id }).update(changes);
    if (!updated) {
      return { ok: false as const };
    }

    await tx.orm.public.AuditLog.create({
      userId: auth.userId,
      action: emailChanged ? "auth.login_identifier_change" : "auth.profile_update",
      entityType: "user",
      entityId: user.id,
      metadata: { fields },
      ipAddress,
      userAgent,
    });

    return { ok: true as const, user: updated, emailChanged };
  }).catch((error: unknown) => {
    // A concurrent change that slipped past the pre-check is the same conflict.
    if (detectUniqueViolation(error) === "email") return { ok: false as const, emailTaken: true };
    throw error;
  });

  if (!result.ok) {
    if ("wrongPassword" in result && result.wrongPassword) {
      profileRateLimiter.recordFailure(auth.userId);
      return fail(
        VALIDATION_FAILED_MESSAGE,
        422,
        { currentPassword: ["INCORRECT"] },
        VALIDATION_FAILED_CODE,
      );
    }
    if ("fieldErrors" in result && result.fieldErrors) {
      return fail(VALIDATION_FAILED_MESSAGE, 422, result.fieldErrors, VALIDATION_FAILED_CODE);
    }
    if ("emailTaken" in result && result.emailTaken) {
      return fail(USER_EMAIL_TAKEN_MESSAGE, 409, undefined, USER_EMAIL_TAKEN_CODE);
    }
    return fail(AUTH_TOKEN_INVALID_MESSAGE, 401, undefined, AUTH_TOKEN_INVALID_CODE);
  }

  const { user } = result;
  if (result.emailChanged) profileRateLimiter.reset(auth.userId);
  return ok(
    {
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      phone: user.phone,
      status: user.status,
    },
    PROFILE_UPDATE_SUCCESS_MESSAGE,
  );
}
