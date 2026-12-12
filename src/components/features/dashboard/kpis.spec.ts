import { describe, expect, it } from 'vitest';

import type { DashboardMetric, DashboardSummary } from '@/types/analytics';

import { summaryToKpis } from './kpis';

const metric = (value: string, changePct: number | null = null): DashboardMetric => ({
  value,
  previous: null,
  changePct,
  direction: null,
});

const summary = (financials: DashboardSummary['financials']): DashboardSummary => ({
  date: '2026-12-11',
  asOf: '2026-12-11T10:00:00+05:30',
  financials,
});

describe('summaryToKpis', () => {
  it('returns no cards without financial access instead of zeros', () => {
    expect(summaryToKpis(summary(undefined))).toEqual([]);
  });

  it('maps sales, net revenue, expenses and profit in card order', () => {
    const kpis = summaryToKpis(
      summary({
        sales: metric('1000.00', 10),
        refunds: metric('100.00'),
        netRevenue: metric('900.00', -2.5),
        expenses: metric('300.00', 0),
        profit: metric('600.00', 4),
      }),
    );
    expect(kpis).toEqual([
      { label: "Today's Sales", value: '1000.00', change: 10 },
      { label: "Today's Income", value: '900.00', change: -2.5 },
      { label: "Today's Expenses", value: '300.00', change: 0 },
      { label: "Today's Profit", value: '600.00', change: 4 },
    ]);
  });

  it('keeps a missing change as null instead of 0%', () => {
    const [sales] = summaryToKpis(
      summary({
        sales: metric('5.50'),
        refunds: metric('0.00'),
        netRevenue: metric('5.50'),
        expenses: metric('0.00'),
        profit: metric('5.50'),
      }),
    );
    expect(sales).toEqual({ label: "Today's Sales", value: '5.50', change: null });
  });
});
