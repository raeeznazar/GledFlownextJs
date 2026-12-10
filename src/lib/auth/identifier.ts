/**
 * Escapes ILIKE wildcards so a lookup by `identifier` matches case-insensitively
 * without `%` / `_` in the input being treated as pattern operators.
 */
export function escapeForIlikeExactMatch(value: string) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
