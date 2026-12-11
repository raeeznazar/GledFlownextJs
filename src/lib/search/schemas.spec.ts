import { describe, expect, it } from 'vitest';

import { searchQuerySchema } from './schemas';

const parse = (query: string) =>
  searchQuerySchema.safeParse(Object.fromEntries(new URLSearchParams(query)));

describe('searchQuerySchema', () => {
  it('trims q and defaults limit to 5', () => {
    const result = parse('q=%20%20anu%20');
    expect(result.success && result.data).toEqual({ q: 'anu', limit: 5 });
  });

  it('accepts limits 1..20', () => {
    expect(parse('q=anu&limit=1').success).toBe(true);
    expect(parse('q=anu&limit=20').success).toBe(true);
  });

  it.each(['limit=0', 'limit=21', 'limit=-1', 'limit=abc', 'limit=2.5', 'limit='])(
    'rejects %s',
    limit => {
      expect(parse(`q=anu&${limit}`).success).toBe(false);
    },
  );

  it('rejects a missing, empty, whitespace-only or one-character q', () => {
    expect(parse('limit=5').success).toBe(false);
    expect(parse('q=').success).toBe(false);
    expect(parse('q=%20%20%20').success).toBe(false);
    expect(parse('q=a').success).toBe(false);
    expect(parse('q=%20a%20').success).toBe(false);
  });

  it('accepts two characters and rejects more than 100', () => {
    expect(parse('q=an').success).toBe(true);
    expect(parse(`q=${'a'.repeat(100)}`).success).toBe(true);
    expect(parse(`q=${'a'.repeat(101)}`).success).toBe(false);
  });
});
