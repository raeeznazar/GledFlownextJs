import { describe, expect, it } from 'vitest';

import { SUMMARY_COLUMNS, summaryRows } from './summary-rows';

describe('SUMMARY_COLUMNS', () => {
  it('lists the four summary table headings', () => {
    expect(SUMMARY_COLUMNS).toEqual(['Metric', 'Value', 'Previous', 'Change %']);
  });
});

describe('summaryRows', () => {
  it('returns no rows for an empty summary', () => {
    expect(summaryRows({})).toEqual([]);
  });

  it('turns camelCase keys into sentence-case labels', () => {
    expect(summaryRows({ netProfitMargin: 5 })[0]?.[0]).toBe('Net profit margin');
  });

  it('keeps a metric object without previous values as nulls', () => {
    expect(summaryRows({ revenue: { value: '10.00' } })).toEqual([
      ['Revenue', '10.00', null, null],
    ]);
  });

  it('renders booleans as Yes and No', () => {
    expect(summaryRows({ closed: true, open: false })).toEqual([
      ['Closed', 'Yes', null, null],
      ['Open', 'No', null, null],
    ]);
  });

  it('renders null, undefined and arrays as empty cells', () => {
    expect(summaryRows({ a: null, b: undefined, c: [1] })).toEqual([
      ['A', null, null, null],
      ['B', null, null, null],
      ['C', null, null, null],
    ]);
  });

  it('formats the largest expense with only the parts present', () => {
    expect(summaryRows({ largestExpense: { amount: '5.00', category: 'Rent' } })[0]?.[1]).toBe(
      '5.00 (Rent)',
    );
  });

  it('formats an amount record without category or date as the bare amount', () => {
    expect(summaryRows({ largestExpense: { amount: '5.00' } })[0]?.[1]).toBe('5.00');
  });
});
