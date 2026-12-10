import { AUTH_TOKEN_INVALID_CODE, AUTH_TOKEN_INVALID_MESSAGE } from "@/lib/auth/constants";
import { db } from "@/prisma/db";

export type SessionGuardError = { ok: false; status: 401; code: typeof AUTH_TOKEN_INVALID_CODE; message: string };
export type SessionGuardSuccess = { ok: true };
export type SessionGuardResult = SessionGuardSuccess | SessionGuardError;

const SESSION_INVALID: SessionGuardError = {
  ok: false,
  status: 401,
  code: AUTH_TOKEN_INVALID_CODE,
  message: AUTH_TOKEN_INVALID_MESSAGE,
};

/**
 * Confirms the session named by the access token is still live and its user is active,
 * without loading role, permissions, or business context (see loadCurrentUser for that).
 */
export async function assertActiveSession(userId: string, sessionId: string): Promise<SessionGuardResult> {
  const now = new Date();

  const session = await db.orm.public.Session.where({ id: sessionId })
    .select("id", "userId", "revokedAt", "expiresAt")
    .first();
  if (!session || session.userId !== userId || session.revokedAt || session.expiresAt <= now) {
    return SESSION_INVALID;
  }

  const user = await db.orm.public.User.where({ id: userId }).select("id", "status").first();
  if (!user || user.status !== "active") {
    return SESSION_INVALID;
  }

  return { ok: true };
}
