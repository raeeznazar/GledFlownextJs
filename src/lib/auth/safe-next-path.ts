export const DEFAULT_POST_LOGIN_PATH = "/dashboard";

const PARSE_BASE = "http://localhost";

/**
 * Returns a same-origin path (with query) that is safe to redirect to after login.
 * Anything absolute, protocol-relative ("//host", "/\host") or unparsable falls back to the dashboard.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw?.startsWith("/")) return DEFAULT_POST_LOGIN_PATH;

  let url: URL;
  try {
    url = new URL(raw, PARSE_BASE);
  } catch {
    return DEFAULT_POST_LOGIN_PATH;
  }

  if (url.origin !== PARSE_BASE || url.pathname === "/" || url.pathname === "/login") {
    return DEFAULT_POST_LOGIN_PATH;
  }
  return `${url.pathname}${url.search}`;
}
