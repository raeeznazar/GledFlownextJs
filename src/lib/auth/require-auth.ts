import type { NextRequest } from "next/server";

import {
  AUTH_TOKEN_EXPIRED_CODE,
  AUTH_TOKEN_EXPIRED_MESSAGE,
  AUTH_TOKEN_INVALID_CODE,
  AUTH_TOKEN_INVALID_MESSAGE,
} from "@/lib/auth/constants";
import { verifyAccessToken, type AccessTokenClaims } from "@/lib/auth/jwt";

export type AuthError = {
  ok: false;
  status: 401;
  code: typeof AUTH_TOKEN_INVALID_CODE | typeof AUTH_TOKEN_EXPIRED_CODE;
  message: string;
};

export type AuthSuccess = {
  ok: true;
  userId: string;
  sessionId: string;
  claims: AccessTokenClaims;
};

export type AuthResult = AuthSuccess | AuthError;

const TOKEN_INVALID: AuthError = { ok: false, status: 401, code: AUTH_TOKEN_INVALID_CODE, message: AUTH_TOKEN_INVALID_MESSAGE };
const TOKEN_EXPIRED: AuthError = { ok: false, status: 401, code: AUTH_TOKEN_EXPIRED_CODE, message: AUTH_TOKEN_EXPIRED_MESSAGE };

function extractBearerToken(req: NextRequest) {
  const header = req.headers.get("authorization");
  if (!header) return null;

  const [scheme, token] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) return null;

  return token;
}

function isExpiredError(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "ERR_JWT_EXPIRED";
}

/** Verifies the request's Bearer access token and extracts its claims. Does not touch the database. */
export async function authenticateRequest(req: NextRequest): Promise<AuthResult> {
  const token = extractBearerToken(req);
  if (!token) return TOKEN_INVALID;

  let claims: AccessTokenClaims;
  try {
    claims = await verifyAccessToken(token);
  } catch (error) {
    return isExpiredError(error) ? TOKEN_EXPIRED : TOKEN_INVALID;
  }

  if (!claims.sub || !claims.sid) return TOKEN_INVALID;

  return { ok: true, userId: claims.sub, sessionId: claims.sid, claims };
}
