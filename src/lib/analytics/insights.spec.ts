import { describe, expect, it } from 'vitest';

import { toDecimal } from '../transactions/money';

import {
  hasEnoughHistory,
  historyDays,
  itemInsight,
  periodPhrase,
  runInsightRules,
  type IInsightContext,
} from './insights';
import { buildItemMetrics } from './item-metrics';
import type { IItemAggregateRow } from './repository';

const item = (over: Partial<IItemAggregateRow>, costEnabled = true) =>
  buildItemMetrics(
    {
      itemId: 'i1', name: 'Color Print', itemType: 'service', categoryName: 'Printing',
      gross: '300.00', refund: '0', quantity: '10', cost: '0', uncostedRows: 0,
      grossPrev: '300.00', refundPrev: '0', quantityPrev: '10', costPrev: '0', uncostedRowsPrev: 0,
      ...over,
    },
    { costEnabled, hasComparison: true, totalNetRevenue: toDecimal('1000') },
  );

const base: IInsightContext = {
  period: 'this month',
  hasComparison: true,
  revenueChangePct: 14,
  items: [],
  expenseCategories: [],
  weekdays: [],
  costAvailable: false,
};

describe('insight rules', () => {
  it('top revenue share names the leading item', () => {
    const { insights } = runInsightRules({ ...base, items: [item({}), item({ itemId: 'i2', name: 'Other', gross: '50.00' })] });
    expect(insights.find(i => i.id === 'rev_share_top_item')).toMatchObject({
      message: 'Color Print generated 30% of your revenue this month.',
      metric: { name: 'revenueSharePct', value: 30, itemId: 'i1' },
    });
  });

  it('expense category spike needs more than +-15% and picks the largest mover', () => {
    const ctx = {
      ...base,
      expenseCategories: [
        { categoryId: 'c1', name: 'Paper', value: toDecimal('122'), previous: toDecimal('100'), changePct: 22 },
        { categoryId: 'c2', name: 'Rent', value: toDecimal('100'), previous: toDecimal('100'), changePct: 0 },
        { categoryId: 'c3', name: 'Ink', value: toDecimal('114'), previous: toDecimal('100'), changePct: 14 },
      ],
    };
    const found = runInsightRules(ctx).insights.find(i => i.id === 'expense_category_spike');
    expect(found).toMatchObject({ tone: 'warning', message: 'Paper expenses increased 22% this month.' });
    const quiet = runInsightRules({ ...ctx, expenseCategories: ctx.expenseCategories.slice(1) });
    expect(quiet.insights.find(i => i.id === 'expense_category_spike')).toBeUndefined();
  });

  it('a falling category is reported as a decrease with a positive tone', () => {
    const out = runInsightRules({
      ...base,
      expenseCategories: [{ categoryId: 'c1', name: 'Paper', value: toDecimal('70'), previous: toDecimal('100'), changePct: -30 }],
    }).insights.find(i => i.id === 'expense_category_spike');
    expect(out).toMatchObject({ tone: 'positive', message: 'Paper expenses decreased 30% this month.' });
  });

  it('best/worst weekday', () => {
    const weekdays = [1, 2, 3, 4, 5, 6, 7].map(dayOfWeek => ({ dayOfWeek, value: toDecimal(dayOfWeek === 6 ? '900' : dayOfWeek === 2 ? '0' : '100') }));
    const found = runInsightRules({ ...base, weekdays }).insights.find(i => i.id === 'best_worst_weekday');
    expect(found?.message).toBe('Saturday is your strongest day for revenue and Tuesday your weakest.');
    expect(runInsightRules({ ...base, weekdays: weekdays.map(d => ({ ...d, value: toDecimal('0') })) }).insights.find(i => i.id === 'best_worst_weekday')).toBeUndefined();
  });

  it('growing and declining items use the +-20% threshold', () => {
    const grow = item({ itemId: 'g', name: 'Grower', gross: '130.00', grossPrev: '100.00' });
    const fall = item({ itemId: 'f', name: 'Faller', gross: '70.00', grossPrev: '100.00' });
    const flat = item({ itemId: 'x', name: 'Flat', gross: '110.00', grossPrev: '100.00' });
    const ids = runInsightRules({ ...base, items: [grow, fall, flat] }).insights.map(i => i.id);
    expect(ids).toContain('item_growing');
    expect(ids).toContain('item_declining');
    const none = runInsightRules({ ...base, items: [flat] }).insights.map(i => i.id);
    expect(none).not.toContain('item_growing');
    expect(none).not.toContain('item_declining');
  });

  it('high-demand/low-margin opportunity needs cost availability (D-15)', () => {
    const lamination = item({ itemId: 'l', name: 'Lamination', gross: '100.00', quantity: '500', cost: '90.00' });
    const withCost = runInsightRules({ ...base, costAvailable: true, items: [lamination] });
    expect(withCost.opportunities).toHaveLength(1);
    expect(withCost.opportunities[0]).toMatchObject({
      kind: 'opportunity', tone: 'info', metric: { itemId: 'l' },
      message: 'Lamination is in high demand but has a low margin — consider a pricing review.',
    });
    expect(runInsightRules({ ...base, costAvailable: false, items: [item({ itemId: 'l' }, false)] }).opportunities).toEqual([]);
  });

  it('revenue versus the previous period', () => {
    expect(runInsightRules(base).insights.find(i => i.id === 'revenue_vs_previous')?.message)
      .toBe('Revenue increased 14% compared with the previous period.');
    expect(runInsightRules({ ...base, revenueChangePct: -8 }).insights.find(i => i.id === 'revenue_vs_previous'))
      .toMatchObject({ tone: 'warning', message: 'Revenue decreased 8% compared with the previous period.' });
    expect(runInsightRules({ ...base, hasComparison: false }).insights.find(i => i.id === 'revenue_vs_previous')).toBeUndefined();
  });

  it('rules are pluggable', () => {
    const custom = runInsightRules(base, [() => [{ id: 'x', kind: 'insight', tone: 'neutral', message: 'm', metric: {} }]]);
    expect(custom.insights.map(i => i.id)).toEqual(['x']);
  });
});

describe('history requirement', () => {
  it('needs 14 days from the first transaction', () => {
    expect(historyDays(null, '2026-09-23')).toBe(0);
    expect(historyDays('2026-09-10', '2026-09-23')).toBe(14);
    expect(hasEnoughHistory(historyDays('2026-09-10', '2026-09-23'))).toBe(true);
    expect(hasEnoughHistory(historyDays('2026-09-11', '2026-09-23'))).toBe(false);
    expect(hasEnoughHistory(historyDays(null, '2026-09-23'))).toBe(false);
  });
});

describe('wording', () => {
  it('period phrases', () => {
    expect(periodPhrase('This month')).toBe('this month');
    expect(periodPhrase('Last 7 days')).toBe('in the last 7 days');
    expect(periodPhrase('Custom range')).toBe('in this period');
  });
  it('item insight is one sentence', () => {
    expect(itemInsight(item({ gross: '0', quantity: '0', grossPrev: '0' }), true, 'this month')).toBe('Color Print had no sales this month.');
    expect(itemInsight(item({ gross: '130.00', grossPrev: '100.00' }), true, 'this month')).toBe('Color Print revenue grew 30% compared with the previous period.');
  });
});
