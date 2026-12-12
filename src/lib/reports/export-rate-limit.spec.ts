import { afterEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ max: 2, windowMs: 60_000 }));
vi.mock('../common/config', () => ({
  readReportConfig: () => ({ exportMaxPerWindow: config.max, exportWindowMs: config.windowMs }),
}));

import { assertExportAllowed, resetExportRateLimit } from './export-rate-limit';

afterEach(() => {
  resetExportRateLimit();
  vi.useRealTimers();
});

describe('assertExportAllowed', () => {
  it('allows up to the configured number of downloads, then answers 429 RATE_LIMITED', () => {
    assertExportAllowed('u1');
    assertExportAllowed('u1');
    expect(() => assertExportAllowed('u1')).toThrowError(
      expect.objectContaining({ status: 429, code: 'RATE_LIMITED' }),
    );
  });

  it('counts each user separately', () => {
    assertExportAllowed('u1');
    assertExportAllowed('u1');
    expect(() => assertExportAllowed('u2')).not.toThrow();
  });

  it('allows downloads again once the window has passed', () => {
    vi.useFakeTimers();
    assertExportAllowed('u1');
    assertExportAllowed('u1');
    vi.advanceTimersByTime(config.windowMs + 1);
    expect(() => assertExportAllowed('u1')).not.toThrow();
  });
});
