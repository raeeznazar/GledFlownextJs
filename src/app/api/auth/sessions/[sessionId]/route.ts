import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  RESOURCE_NOT_FOUND_CODE,
  RESOURCE_NOT_FOUND_MESSAGE,
  SESSION_REVOKED_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { authenticateRequest } from "@/lib/auth/require-auth";
import { assertActiveSession } from "@/lib/auth/session-guard";
import { getClientMetadata } from "@/lib/auth/session-response";
import { db } from "@/prisma/db";

const sessionIdSchema = z.uuid();

type Params = Promise<{ sessionId: string }>;

// Revokes one device session belonging to the authenticated user (sign out one device).
export async function DELETE(req: NextRequest, { params }: { params: Params }) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const guard = await assertActiveSession(auth.userId, auth.sessionId);
  if (!guard.ok) {
    return fail(guard.message, guard.status, undefined, guard.code);
  }

  const { sessionId } = await params;
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { sessionId: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
  }

  const { ipAddress, userAgent } = getClientMetadata(req);

  const result = await db.transaction(async (tx) => {
    const session = await tx.orm.public.Session.where({ id: sessionId }).forUpdate().first();

    // Same response whether the session doesn't exist or belongs to someone else,
    // so we never reveal that another user's session exists.
    if (!session || session.userId !== auth.userId) {
      return { ok: false as const };
    }

    if (!session.revokedAt) {
      const now = new Date();

      await tx.orm.public.Session.where({ id: session.id }).update({ revokedAt: now });

      await tx.orm.public.AuditLog.create({
        userId: auth.userId,
        action: "auth.session_revoke",
        entityType: "session",
        entityId: session.id,
        metadata: { currentSessionId: auth.sessionId },
        ipAddress,
        userAgent,
      });
    }

    return { ok: true as const };
  });

  if (!result.ok) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  return ok(null, SESSION_REVOKED_MESSAGE);
}
