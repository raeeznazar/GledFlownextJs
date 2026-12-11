import { describe, expect, it } from 'vitest';

import { assertRangeWithinLimit, autoGranularity } from './period';

const gran = (from: string, to: string, days: number) => autoGranularity({ from, to, days });

describe('assertRangeWithinLimit (three years)', () => {
  it('accepts exactly three years and rejects one day more', () => {
    expect(() => assertRangeWithinLimit({ dateFrom: '2023-01-01', dateTo: '2025-12-31' })).not.toThrow();
    expect(() => assertRangeWithinLimit({ dateFrom: '2023-01-01', dateTo: '2026-01-01' })).toThrow(
      expect.objectContaining({ status: 422, code: 'DATE_RANGE_TOO_LARGE' }),
    );
  });
  it('ignores presets (no dates)', () => {
    expect(() => assertRangeWithinLimit({})).not.toThrow();
  });
});

describe('autoGranularity', () => {
  it('uses day up to 45 days', () => {
    expect(gran('2026-01-01', '2026-02-14', 45)).toBe('day');
    expect(gran('2026-01-01', '2026-02-15', 46)).toBe('month');
  });
  it('uses month up to 18 months, then year', () => {
    expect(gran('2025-01-01', '2026-06-30', 546)).toBe('month');
    expect(gran('2025-01-01', '2026-07-01', 547)).toBe('year');
  });
});
