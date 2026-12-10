import { describe, expect, it } from 'vitest';

import { ifNoneMatchHit, parseIfNoneMatch } from './etag';

describe('parseIfNoneMatch', () => {
  it('returns nothing for a missing or blank header', () => {
    expect(parseIfNoneMatch(null)).toEqual([]);
    expect(parseIfNoneMatch('')).toEqual([]);
  });
  it('parses comma lists with spaces, strips the weak prefix, keeps *', () => {
    expect(parseIfNoneMatch('"a", W/"b" ,"c"')).toEqual(['"a"', '"b"', '"c"']);
    expect(parseIfNoneMatch('*')).toEqual(['*']);
  });
  it('tolerates commas inside a quoted tag and skips garbage', () => {
    expect(parseIfNoneMatch('"a,b", junk, "c"')).toEqual(['"a,b"', '"c"']);
  });
});

describe('ifNoneMatchHit', () => {
  const etag = '"lk_abc"';
  it('matches exact, weak, listed and wildcard values', () => {
    expect(ifNoneMatchHit('"lk_abc"', etag)).toBe(true);
    expect(ifNoneMatchHit('W/"lk_abc"', etag)).toBe(true);
    expect(ifNoneMatchHit('"x", "lk_abc"', etag)).toBe(true);
    expect(ifNoneMatchHit('*', etag)).toBe(true);
  });
  it('does not match other tags, unquoted values or no header', () => {
    expect(ifNoneMatchHit('"lk_other"', etag)).toBe(false);
    expect(ifNoneMatchHit('lk_abc', etag)).toBe(false);
    expect(ifNoneMatchHit(null, etag)).toBe(false);
  });
});
