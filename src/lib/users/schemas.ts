import { z } from "zod";

import { MAX_PERMISSIONS_PER_REQUEST } from "@/lib/auth/constants";

export type UserRouteParams = Promise<{ userId: string }>;

export const userIdSchema = z.uuid();

export const emailFieldSchema = z.string().trim().toLowerCase().email("INVALID_FORMAT");

export const usernameFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "TOO_SHORT")
  .max(30, "TOO_LONG")
  .regex(/^[a-z0-9._-]+$/, "INVALID_FORMAT");

export const permissionKeysSchema = z.array(z.string().max(64)).max(MAX_PERMISSIONS_PER_REQUEST);

export function hasLoginIdentifier(email: string | null, username: string | null): boolean {
  return Boolean(email) || Boolean(username);
}

export const LOGIN_IDENTIFIER_REQUIRED_ERRORS = {
  email: ["REQUIRED_ONE_OF_EMAIL_USERNAME"],
  username: ["REQUIRED_ONE_OF_EMAIL_USERNAME"],
};
