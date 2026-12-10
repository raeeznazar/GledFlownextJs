import { describe, expect, it } from 'vitest';

import { diffFields } from './audit.service';

describe('diffFields', () => {
  it('returns only changed keys with old/new values', () => {
    expect(diffFields({ a: 1, b: 'x', c: null }, { a: 1, b: 'y', c: undefined })).toEqual({
      b: { old: 'x', new: 'y' },
    });
  });
  it('treats missing before-values as null', () => {
    expect(diffFields({}, { a: 'v' })).toEqual({ a: { old: null, new: 'v' } });
  });
});
