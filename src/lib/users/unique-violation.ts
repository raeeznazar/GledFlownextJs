export type UniqueViolationTarget = "email" | "username" | "unknown";

function collectMessages(error: unknown, depth = 0): string[] {
  if (!error || typeof error !== "object" || depth > 4) return [];
  const { message, cause, code, constraint } = error as Record<string, unknown>;
  return [
    typeof message === "string" ? message : "",
    typeof code === "string" ? code : "",
    typeof constraint === "string" ? constraint : "",
    ...collectMessages(cause, depth + 1),
  ];
}

/** Detects a Postgres unique-index violation on users (race past the pre-check), or null if unrelated. */
export function detectUniqueViolation(error: unknown): UniqueViolationTarget | null {
  const text = collectMessages(error).join(" ");
  if (!/23505|duplicate key|unique/i.test(text)) return null;
  if (text.includes("users_email_lower_unique")) return "email";
  if (text.includes("users_username_lower_unique")) return "username";
  return "unknown";
}
