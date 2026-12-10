import { and } from "@prisma/orm-postgres/orm-client";
import { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api-response";
import { SESSIONS_FETCHED_MESSAGE } from "@/lib/auth/constants";
import { authenticateRequest } from "@/lib/auth/require-auth";
import { assertActiveSession } from "@/lib/auth/session-guard";
import { db } from "@/prisma/db";

// Lists the authenticated user's active (non-revoked, unexpired) sessions.
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const guard = await assertActiveSession(auth.userId, auth.sessionId);
  if (!guard.ok) {
    return fail(guard.message, guard.status, undefined, guard.code);
  }

  const now = new Date();

  const sessions = await db.orm.public.Session.select("id", "createdAt", "lastUsedAt", "expiresAt")
    .where((s) => and(s.userId.eq(auth.userId), s.revokedAt.isNull(), s.expiresAt.gt(now)))
    .orderBy((s) => s.createdAt.desc())
    .all();

  const data = sessions.map((session) => ({
    id: session.id,
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastUsedAt ? session.lastUsedAt.toISOString() : null,
    expiresAt: session.expiresAt.toISOString(),
    isCurrent: session.id === auth.sessionId,
  }));

  return ok(data, SESSIONS_FETCHED_MESSAGE);
}
