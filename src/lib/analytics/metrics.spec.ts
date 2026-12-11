import { describe, expect, it } from 'vitest';

import { toDecimal } from '../transactions/money';

import { buildItemMetrics } from './item-metrics';
import {
  averagePerDay,
  buildNumberMetric,
  changePercent,
  computeFigures,
  marginOf,
} from './metrics';
import type { IItemAggregateRow } from './repository';
import { sortItemMetrics } from './analytics.service';

const d = toDecimal;

describe('financial figures', () => {
  it('netRevenue = gross - refunds and profit = net - expenses, exactly', () => {
    const f = computeFigures({ income: '0.30', refund: '0.10', expense: '0.05', incomeCount: 2 });
    expect([f.netRevenue.toFixed(2), f.profit.toFixed(2)]).toEqual(['0.20', '0.15']);
  });

  it('margin is null when netRevenue is zero', () => {
    expect(marginOf(d('-5'), d('0'))).toBeNull();
    expect(marginOf(d('251250'), d('410150'))).toBe(61.3);
  });

  it('changePct is relative to |previous| and null for a zero previous', () => {
    expect(changePercent(d('412300'), d('361800'))).toBe(14);
    expect(changePercent(d('5'), d('0'))).toBeNull();
    expect(changePercent(d('0.9'), d('1'))).toBe(-10);
    expect(changePercent(d('1'), d('1'))).toBe(0);
  });

  it('margin comparison matches the spec example (61.3 vs 63.8 -> -3.9%)', () => {
    expect(buildNumberMetric(61.3, 63.8, true)).toMatchObject({ changePct: -3.9, direction: 'down' });
  });

  it('no comparison leaves previous/changePct/direction null', () => {
    expect(buildNumberMetric(5, null, false)).toEqual({ value: 5, previous: null, changePct: null, direction: null });
  });

  it('averageDailyExpense matches the spec example', () => {
    expect(averagePerDay(d('158900'), 23).toFixed(2)).toBe('6908.70');
  });
});

const row = (over: Partial<IItemAggregateRow>): IItemAggregateRow => ({
  itemId: 'a', name: 'A', itemType: 'service', categoryName: 'Cat',
  gross: '150.00', refund: '20.00', quantity: '15.000', cost: '60.00000', uncostedRows: 0,
  grossPrev: '80.00', refundPrev: '0.00', quantityPrev: '8.000', costPrev: '32.00000', uncostedRowsPrev: 0,
  ...over,
});
const opts = { costEnabled: true, hasComparison: true, totalNetRevenue: d('360') };

describe('buildItemMetrics', () => {
  it('computes net revenue, cost, profit, margin, share and growth from snapshots', () => {
    const m = buildItemMetrics(row({}), opts);
    expect([m.netRevenue.toFixed(2), m.cost?.toFixed(2), m.profit?.toFixed(2)]).toEqual(['130.00', '60.00', '70.00']);
    expect([m.marginPct, m.revenueSharePct, m.growthPct]).toEqual([53.8, 36.1, 62.5]);
  });

  it('cost is null without D-15, for the unassigned row, and for partially costed items', () => {
    expect(buildItemMetrics(row({}), { ...opts, costEnabled: false })).toMatchObject({ cost: null, profit: null, marginPct: null });
    expect(buildItemMetrics(row({ itemId: null, name: null }), opts)).toMatchObject({ name: 'Unassigned', cost: null });
    expect(buildItemMetrics(row({ uncostedRows: 1 }), opts)).toMatchObject({ cost: null, profit: null });
  });

  it('growth is null without a comparison or a previous baseline', () => {
    expect(buildItemMetrics(row({}), { ...opts, hasComparison: false }).growthPct).toBeNull();
    expect(buildItemMetrics(row({ grossPrev: '0' }), opts).growthPct).toBeNull();
  });
});

describe('sortItemMetrics', () => {
  const a = buildItemMetrics(row({ itemId: 'a', name: 'Alpha', gross: '100.00', refund: '0' }), opts);
  const b = buildItemMetrics(row({ itemId: 'b', name: 'Beta', gross: '100.00', refund: '0' }), opts);
  const c = buildItemMetrics(row({ itemId: 'c', name: 'Gamma', gross: '300.00', refund: '0' }), opts);
  const noCost = buildItemMetrics(row({ itemId: 'd', name: 'Delta', gross: '999.00', uncostedRows: 2 }), opts);

  it('desc by revenue with a deterministic name tie-break', () => {
    expect(sortItemMetrics([b, a, c], 'revenue', 'desc').map(m => m.name)).toEqual(['Gamma', 'Alpha', 'Beta']);
  });
  it('asc reverses the primary key but keeps the tie-break', () => {
    expect(sortItemMetrics([c, b, a], 'revenue', 'asc').map(m => m.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
  it('items with no value for the rank key go last in both directions', () => {
    expect(sortItemMetrics([noCost, c, a], 'profit', 'desc').at(-1)?.name).toBe('Delta');
    expect(sortItemMetrics([noCost, c, a], 'profit', 'asc').at(-1)?.name).toBe('Delta');
  });
});
