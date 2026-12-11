import { describe, expect, it } from 'vitest';

import { buildSearchTerms } from './terms';

describe('buildSearchTerms', () => {
  it('wraps text in wildcards and escapes LIKE metacharacters', () => {
    expect(buildSearchTerms('anu').text).toBe('%anu%');
    expect(buildSearchTerms('50%_off').text).toBe('%50\\%\\_off%');
    expect(buildSearchTerms('a\\b').text).toBe('%a\\\\b%');
  });

  it('derives a digits-only phone pattern from phone-shaped queries', () => {
    expect(buildSearchTerms('98765').phone).toBe('%98765%');
    expect(buildSearchTerms('+91 98765-43210').phone).toBe('%919876543210%');
    expect(buildSearchTerms('(98) 76').phone).toBe('%9876%');
  });

  it('skips the phone pattern for names, single digits and mixed text', () => {
    expect(buildSearchTerms('anu').phone).toBeNull();
    expect(buildSearchTerms('7').phone).toBeNull();
    expect(buildSearchTerms('INC-2026').phone).toBeNull();
  });

  it('treats whole and two-decimal numbers as amounts, normalised to two decimals', () => {
    expect(buildSearchTerms('450').amount).toBe('450.00');
    expect(buildSearchTerms('450.5').amount).toBe('450.50');
    expect(buildSearchTerms('450.50').amount).toBe('450.50');
  });

  it('rejects non-amounts and out-of-range numbers', () => {
    expect(buildSearchTerms('450.555').amount).toBeNull();
    expect(buildSearchTerms('12abc').amount).toBeNull();
    expect(buildSearchTerms('1'.repeat(13)).amount).toBeNull();
  });

  it('recognises a UUID for an exact id match, lowercased', () => {
    const id = '0198A2C0-0000-7000-8000-000000000001';
    expect(buildSearchTerms(id).id).toBe(id.toLowerCase());
    expect(buildSearchTerms('0198a2c0').id).toBeNull();
  });
});
