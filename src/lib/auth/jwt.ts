import { SignJWT, jwtVerify, type JWTPayload } from "jose";

import { ConfigurationError } from "@/lib/config-error";

import { ACCESS_TOKEN_TTL_SECONDS } from "./constants";

function getSecretKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new ConfigurationError("JWT_SECRET is not set");
  }
  return new TextEncoder().encode(secret);
}

export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  sid: string;
  pv: number;
}

export async function signAccessToken(claims: { userId: string; sessionId: string; permissionsVersion: number }) {
  const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000);

  const token = await new SignJWT({ sid: claims.sessionId, pv: claims.permissionsVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(getSecretKey());

  return { token, expiresAt };
}

export async function verifyAccessToken(token: string) {
  const { payload } = await jwtVerify<AccessTokenClaims>(token, getSecretKey());
  return payload;
}
