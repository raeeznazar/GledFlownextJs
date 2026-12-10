import { isIP } from 'node:net';

import { AUDIT_IP_MAX_LENGTH, AUDIT_PLATFORM_MAX_LENGTH } from './constants';

const PLATFORM_UNSAFE_CHARS = /[^A-Za-z0-9._\- ]/g;

/**
 * Client-supplied `x-client-platform` -> a value that always fits audit_logs.platform.
 * Trims, drops anything outside [A-Za-z0-9._- space], truncates; blank -> null.
 */
export function sanitizePlatform(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const cleaned = raw
    .replace(PLATFORM_UNSAFE_CHARS, '')
    .trim()
    .slice(0, AUDIT_PLATFORM_MAX_LENGTH)
    .trim();
  return cleaned === '' ? null : cleaned;
}

/**
 * First entry of `x-forwarded-for`, only if it is a valid IPv4/IPv6 address; else null.
 * SECURITY: this header is client-controlled unless a trusted reverse proxy overwrites it.
 * Treat the result as trustworthy only when the app is deployed behind such a proxy.
 */
export function sanitizeForwardedIp(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const first = (raw.split(',')[0] ?? '').trim();
  if (first.length === 0 || first.length > AUDIT_IP_MAX_LENGTH || isIP(first) === 0) {
    return null;
  }
  return first;
}
