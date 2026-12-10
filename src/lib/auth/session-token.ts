import { createHash, randomBytes } from "node:crypto";

export function generateRefreshToken() {
  const secret = randomBytes(48).toString("base64url");
  const tokenHash = hashRefreshToken(secret);
  return { secret, tokenHash };
}

export function hashRefreshToken(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}
