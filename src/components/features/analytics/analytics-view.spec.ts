import { describe, expect, it } from 'vitest';

import type { SummaryMoneyMetric, SummaryNumberMetric } from '@/types/analytics';

import {
  averageOrderValue,
  marginPointChange,
  toRevenuePoints,
  toSalesExpensePoints,
} from './analytics-view';

const money = (value: string): SummaryMoneyMetric => ({
  value,
  previous: null,
  changePct: null,
  direction: null,
});
const count = (value: number | null, previous: number | null = null): SummaryNumberMetric => ({
  value,
  previous,
  changePct: null,
  direction: null,
});

describe('averageOrderValue', () => {
  it('divides exactly and rounds to two decimals', () => {
    expect(averageOrderValue(money('100.00'), count(3))).toBe(33.33);
  });

  it('is 0 without orders or without revenue', () => {
    expect(averageOrderValue(money('100.00'), count(0))).toBe(0);
    expect(averageOrderValue(money('100.00'), count(null))).toBe(0);
    expect(averageOrderValue(undefined, count(2))).toBe(0);
  });
});

describe('marginPointChange', () => {
  it('is the difference in percentage points', () => {
    expect(marginPointChange(count(42.5, 40))).toBe(2.5);
    expect(marginPointChange(count(30, 35.25))).toBe(-5.3);
  });

  it('is null without a baseline or a value', () => {
    expect(marginPointChange(count(42, null))).toBeNull();
    expect(marginPointChange(count(null, 40))).toBeNull();
    expect(marginPointChange(undefined)).toBeNull();
  });
});

describe('chart points', () => {
  const buckets = [
    { start: '2026-11-01', label: 'Nov', grossRevenue: '120.50', expenses: '20.25' },
    { start: '2026-12-01', label: 'Dec' },
  ];

  it('maps month buckets to sales/expense points, missing values as 0', () => {
    expect(toSalesExpensePoints(buckets)).toEqual([
      { label: 'Nov', sales: 120.5, expenses: 20.25 },
      { label: 'Dec', sales: 0, expenses: 0 },
    ]);
  });

  it('maps buckets to single-series revenue points', () => {
    expect(toRevenuePoints(buckets)).toEqual([
      { label: 'Nov', value: 120.5 },
      { label: 'Dec', value: 0 },
    ]);
  });
});
