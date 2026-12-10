import type { NextRequest } from "next/server";

import { FORBIDDEN_CODE, FORBIDDEN_MESSAGE } from "@/lib/auth/constants";
import { loadCurrentUser, type CurrentUserSuccess } from "@/lib/auth/current-user";
import { authenticateRequest } from "@/lib/auth/require-auth";

export type PermissionError =
  | { ok: false; status: 401; code: string; message: string }
  | { ok: false; status: 403; code: typeof FORBIDDEN_CODE; message: string }
  | { ok: false; status: 500; code: string; message: string };

export type PermissionSuccess = CurrentUserSuccess & { sessionId: string };

export type PermissionResult = PermissionSuccess | PermissionError;

/**
 * Authenticates the request, loads the current user's role and effective
 * permissions (via the existing loadCurrentUser), then checks for the given
 * permission key. Authorization is permission-based, never by role name.
 */
export async function requirePermission(req: NextRequest, permissionKey: string): Promise<PermissionResult> {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return { ok: false, status: auth.status, code: auth.code, message: auth.message };
  }

  const current = await loadCurrentUser(auth.userId, auth.sessionId);
  if (!current.ok) {
    return current;
  }

  if (!current.permissions.includes(permissionKey)) {
    return { ok: false, status: 403, code: FORBIDDEN_CODE, message: FORBIDDEN_MESSAGE };
  }

  return { ...current, sessionId: auth.sessionId };
}
