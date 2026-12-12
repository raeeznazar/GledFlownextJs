import { describe, expect, it } from 'vitest';

import { isForeignKeyViolation } from './db-helpers';

describe('isForeignKeyViolation', () => {
  it('matches the SQLSTATE code on the error', () => {
    expect(isForeignKeyViolation({ message: 'boom', code: '23503' })).toBe(true);
  });

  it('matches the message text', () => {
    expect(isForeignKeyViolation(new Error('violates foreign key constraint "x"'))).toBe(true);
  });

  it('walks the cause chain', () => {
    const error = new Error('query failed', { cause: { code: '23503' } });
    expect(isForeignKeyViolation(error)).toBe(true);
  });

  it('ignores unrelated errors and non-objects', () => {
    expect(isForeignKeyViolation(new Error('duplicate key'))).toBe(false);
    expect(isForeignKeyViolation(null)).toBe(false);
    expect(isForeignKeyViolation('23503')).toBe(false);
  });

  it('stops at a bounded depth', () => {
    let error: unknown = { code: '23503' };
    for (let i = 0; i < 6; i += 1) error = { cause: error };
    expect(isForeignKeyViolation(error)).toBe(false);
  });
});
