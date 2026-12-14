import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assertImportAllowed, resetImportRateLimit } from './import-rate-limit';

describe('assertImportAllowed', () => {
  beforeEach(() => {
    vi.stubEnv('TRANSACTION_IMPORT_MAX_PER_WINDOW', '2');
    resetImportRateLimit();
  });

  it('allows up to the configured number of uploads, then answers 429 RATE_LIMITED', () => {
    assertImportAllowed('user-1');
    assertImportAllowed('user-1');

    expect(() => assertImportAllowed('user-1')).toThrow(
      expect.objectContaining({ status: 429, code: 'RATE_LIMITED' }),
    );
  });

  it('counts each user separately', () => {
    assertImportAllowed('user-1');
    assertImportAllowed('user-1');

    expect(() => assertImportAllowed('user-2')).not.toThrow();
  });
});
