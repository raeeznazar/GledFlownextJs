import { describe, expect, it } from 'vitest';

import { toDecimal } from '../transactions/money';

import { dayWindow, expectedCashOf } from './day-closing.service';
import { sortMethods, sumExpected, toOpenJson, type IExpectedMethod } from './mapper';
import {
  closingDateParamSchema,
  dayClosingCreateSchema,
  dayClosingListQuerySchema,
} from './schemas';

const method = (name: string, amount: string, id = name): IExpectedMethod => ({
  paymentMethodId: id,
  paymentMethod: name,
  expectedAmount: toDecimal(amount),
});

describe('dayWindow (business timezone -> UTC)', () => {
  it('Asia/Kolkata day 2026-12-10 is 2026-12-09T18:30Z .. 2026-12-10T18:30Z (end exclusive)', () => {
    const w = dayWindow('2026-12-10', 'Asia/Kolkata');
    expect(w.fromInstant.toISOString()).toBe('2026-12-09T18:30:00.000Z');
    expect(w.toInstant.toISOString()).toBe('2026-12-10T18:30:00.000Z');
  });
  it('handles a DST change (a 23-hour day in New York)', () => {
    const w = dayWindow('2026-03-08', 'America/New_York');
    expect((w.toInstant.getTime() - w.fromInstant.getTime()) / 3_600_000).toBe(23);
  });
});

describe('expected cash', () => {
  it('is the method named Cash, case-insensitively', () => {
    expect(expectedCashOf([method('UPI', '5'), method('CASH', '12.50')]).toFixed(2)).toBe('12.50');
  });
  it('is 0.00 when the business has no Cash method', () => {
    expect(expectedCashOf([method('UPI', '5')]).toFixed(2)).toBe('0.00');
  });
  it('can be negative (cash refunds exceed cash sales)', () => {
    expect(expectedCashOf([method('Cash', '-20')]).toFixed(2)).toBe('-20.00');
  });
});

describe('mapper', () => {
  it('sorts methods by name then id and totals them exactly', () => {
    const list = [
      method('UPI', '0.10', 'b'),
      method('Bank', '0.20', 'a'),
      method('Cash', '0.30', 'c'),
    ];
    expect(sortMethods(list).map(m => m.paymentMethod)).toEqual(['Bank', 'Cash', 'UPI']);
    expect(sumExpected(list).toFixed(2)).toBe('0.60');
  });
  it('open preview has null reconciliation and money strings', () => {
    const json = toOpenJson(
      '2026-12-10',
      'INR',
      'Asia/Kolkata',
      [method('Cash', '12500')],
      toDecimal('12500'),
    ) as {
      isClosed: boolean;
      expectedTotal: string;
      cashReconciliation: Record<string, unknown>;
    };
    expect(json).toMatchObject({ isClosed: false, expectedTotal: '12500.00' });
    expect(json.cashReconciliation).toEqual({
      expectedCash: '12500.00',
      actualCash: null,
      variance: null,
      varianceReason: null,
    });
  });
});

describe('schemas', () => {
  const ok = { closingDate: '2026-12-10', actualCash: '12300.00' };
  it('accepts a valid body and trims the reason', () => {
    expect(
      dayClosingCreateSchema.parse({ ...ok, varianceReason: '  short  ' }).varianceReason,
    ).toBe('short');
  });
  it('rejects bad amounts: negative, 3 decimals, floats, NaN, Infinity, numbers, empty', () => {
    for (const actualCash of [
      '-1.00',
      '1.234',
      '1e3',
      'NaN',
      'Infinity',
      '',
      ' 5',
      '1,000',
      '9999999999999.00',
    ]) {
      expect(dayClosingCreateSchema.safeParse({ ...ok, actualCash }).success, actualCash).toBe(
        false,
      );
    }
    expect(dayClosingCreateSchema.safeParse({ ...ok, actualCash: 12.5 }).success).toBe(false);
  });
  it('rejects client-supplied expectedCash/variance and impossible dates', () => {
    expect(dayClosingCreateSchema.safeParse({ ...ok, expectedCash: '1.00' }).success).toBe(false);
    expect(dayClosingCreateSchema.safeParse({ ...ok, variance: '1.00' }).success).toBe(false);
    expect(dayClosingCreateSchema.safeParse({ ...ok, closingDate: '2026-02-30' }).success).toBe(
      false,
    );
    expect(closingDateParamSchema.safeParse('2026-3-1').success).toBe(false);
  });
  it('rejects a reason over 1000 characters', () => {
    expect(
      dayClosingCreateSchema.safeParse({ ...ok, varianceReason: 'x'.repeat(1001) }).success,
    ).toBe(false);
  });
  it('list query: defaults, bounds and range order', () => {
    const q = dayClosingListQuerySchema.parse({});
    expect([q.page, q.limit, q.sortBy, q.sortOrder]).toEqual([1, 20, 'closingDate', 'desc']);
    for (const bad of [
      { page: '0' },
      { limit: '101' },
      { dateFrom: '2026-01-02', dateTo: '2026-01-01' },
      { dateFrom: 'x' },
      { sortBy: 'name' },
    ]) {
      expect(dayClosingListQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
