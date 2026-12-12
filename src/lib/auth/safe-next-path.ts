export const DEFAULT_POST_LOGIN_PATH = "/dashboard";
export const LOGIN_PATH = "/login";

const PARSE_BASE = "http://localhost";

// Next treats "/login/" and "/LOGIN" as the login page, so compare a normalised pathname.
function isLoginOrRoot(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // keep the raw pathname; it cannot match a clean path anyway
  }
  const normalised = decoded.toLowerCase().replace(/\/+$/, "");
  return normalised === "" || normalised === LOGIN_PATH;
}

/**
 * Returns a same-origin path (with query) that is safe to redirect to after login.
 * Anything absolute, protocol-relative ("//host", "/\host") or unparsable falls back to the
 * dashboard, as do the root and the login page itself (any case, trailing slash allowed).
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw?.startsWith("/")) return DEFAULT_POST_LOGIN_PATH;

  let url: URL;
  try {
    url = new URL(raw, PARSE_BASE);
  } catch {
    return DEFAULT_POST_LOGIN_PATH;
  }

  if (url.origin !== PARSE_BASE || isLoginOrRoot(url.pathname)) {
    return DEFAULT_POST_LOGIN_PATH;
  }
  return `${url.pathname}${url.search}`;
}
