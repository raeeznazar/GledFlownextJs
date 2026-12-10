import { describe, expect, it } from 'vitest';

import { AUDIT_PLATFORM_MAX_LENGTH } from './constants';
import { sanitizeForwardedIp, sanitizePlatform } from './request-meta';

describe('sanitizePlatform', () => {
  it('passes safe values through trimmed', () => {
    expect(sanitizePlatform('  ios-app 1.2 ')).toBe('ios-app 1.2');
  });
  it('truncates to the column length', () => {
    const out = sanitizePlatform('a'.repeat(500));
    expect(out).toHaveLength(AUDIT_PLATFORM_MAX_LENGTH);
  });
  it('strips unsafe characters and returns null for empty results', () => {
    expect(sanitizePlatform('web<script>')).toBe('webscript');
    expect(sanitizePlatform('<>;\n')).toBeNull();
    expect(sanitizePlatform('')).toBeNull();
    expect(sanitizePlatform(null)).toBeNull();
  });
});

describe('sanitizeForwardedIp', () => {
  it('takes only the first valid IP', () => {
    expect(sanitizeForwardedIp('203.0.113.7, 10.0.0.1')).toBe('203.0.113.7');
    expect(sanitizeForwardedIp('2001:db8::1')).toBe('2001:db8::1');
  });
  it('ignores invalid or oversized values', () => {
    expect(sanitizeForwardedIp('not-an-ip, 1.2.3.4')).toBeNull();
    expect(sanitizeForwardedIp('1'.repeat(100))).toBeNull();
    expect(sanitizeForwardedIp('')).toBeNull();
    expect(sanitizeForwardedIp(undefined)).toBeNull();
  });
});
