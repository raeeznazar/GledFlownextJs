import { describe, expect, it } from 'vitest';

import { toDecimal } from '../transactions/money';

import { UNASSIGNED_ITEM_LABEL } from './constants';
import { buildItemMetrics, toItemRowJson, type IItemMetricsOptions } from './item-metrics';
import type { IItemAggregateRow } from './repository';

const row = (overrides: Partial<IItemAggregateRow> = {}): IItemAggregateRow => ({
  itemId: 'item-1',
  name: 'Tea',
  itemType: 'product',
  categoryName: 'Drinks',
  gross: '500.00',
  refund: '50.00',
  quantity: '10',
  cost: '200.00',
  uncostedRows: 0,
  grossPrev: '300.00',
  refundPrev: '0.00',
  quantityPrev: '6',
  costPrev: '120.00',
  uncostedRowsPrev: 0,
  ...overrides,
});

const options = (overrides: Partial<IItemMetricsOptions> = {}): IItemMetricsOptions => ({
  costEnabled: true,
  hasComparison: true,
  totalNetRevenue: toDecimal('900.00'),
  ...overrides,
});

describe('buildItemMetrics', () => {
  it('computes net revenue as gross minus refunds for both windows', () => {
    const metrics = buildItemMetrics(row(), options());
    expect(metrics.netRevenue.toFixed(2)).toBe('450.00');
    expect(metrics.netRevenuePrev.toFixed(2)).toBe('300.00');
  });

  it('computes profit and margin from cost when cost is enabled', () => {
    const metrics = buildItemMetrics(row(), options());
    expect(metrics.cost?.toFixed(2)).toBe('200.00');
    expect(metrics.profit?.toFixed(2)).toBe('250.00');
    expect(metrics.profitPrev?.toFixed(2)).toBe('180.00');
    expect(metrics.marginPct).toBe(55.6);
  });

  it('hides cost, profit and margin when cost is disabled', () => {
    const metrics = buildItemMetrics(row(), options({ costEnabled: false }));
    expect(metrics.cost).toBeNull();
    expect(metrics.costPrev).toBeNull();
    expect(metrics.profit).toBeNull();
    expect(metrics.profitPrev).toBeNull();
    expect(metrics.marginPct).toBeNull();
  });

  it('hides cost when any income row in the window has no cost snapshot', () => {
    const metrics = buildItemMetrics(row({ uncostedRows: 1 }), options());
    expect(metrics.cost).toBeNull();
    expect(metrics.profit).toBeNull();
    expect(metrics.marginPct).toBeNull();
  });

  it('judges the previous window cost independently of the current one', () => {
    const metrics = buildItemMetrics(row({ uncostedRowsPrev: 2 }), options());
    expect(metrics.cost?.toFixed(2)).toBe('200.00');
    expect(metrics.costPrev).toBeNull();
    expect(metrics.profitPrev).toBeNull();
  });

  it('never reports cost for the unassigned row', () => {
    const metrics = buildItemMetrics(row({ itemId: null, name: null }), options());
    expect(metrics.cost).toBeNull();
    expect(metrics.profit).toBeNull();
  });

  it('labels a row without a name as Unassigned', () => {
    const metrics = buildItemMetrics(row({ itemId: null, name: null }), options());
    expect(metrics.name).toBe(UNASSIGNED_ITEM_LABEL);
  });

  it('maps category name and item type through', () => {
    const metrics = buildItemMetrics(row(), options());
    expect(metrics.category).toBe('Drinks');
    expect(metrics.itemType).toBe('product');
  });

  it('computes the revenue share against the whole-range net revenue', () => {
    const metrics = buildItemMetrics(row(), options());
    expect(metrics.revenueSharePct).toBe(50);
  });

  it('returns a null revenue share when the range has no net revenue', () => {
    const metrics = buildItemMetrics(row(), options({ totalNetRevenue: toDecimal('0') }));
    expect(metrics.revenueSharePct).toBeNull();
  });

  it('computes growth against the previous window when a comparison exists', () => {
    const metrics = buildItemMetrics(row(), options());
    expect(metrics.growthPct).toBe(50);
  });

  it('returns null growth when there is no comparison', () => {
    const metrics = buildItemMetrics(row(), options({ hasComparison: false }));
    expect(metrics.growthPct).toBeNull();
  });

  it('returns null growth when the previous net revenue is zero', () => {
    const metrics = buildItemMetrics(row({ grossPrev: '0', refundPrev: '0' }), options());
    expect(metrics.growthPct).toBeNull();
  });

  it('returns a null margin when net revenue is zero', () => {
    const metrics = buildItemMetrics(row({ gross: '50.00', refund: '50.00' }), options());
    expect(metrics.profit?.toFixed(2)).toBe('-200.00');
    expect(metrics.marginPct).toBeNull();
  });
});

describe('toItemRowJson', () => {
  it('formats money with two decimals and quantity without trailing zeros', () => {
    const json = toItemRowJson(buildItemMetrics(row({ quantity: '2.500' }), options()));
    expect(json['quantity']).toBe('2.5');
    expect(json['netRevenue']).toBe('450.00');
    expect(json['cost']).toBe('200.00');
    expect(json['profit']).toBe('250.00');
  });

  it('nests the item identity', () => {
    const json = toItemRowJson(buildItemMetrics(row(), options()));
    expect(json['item']).toEqual({
      id: 'item-1',
      name: 'Tea',
      itemType: 'product',
      category: 'Drinks',
    });
  });

  it('serialises unavailable cost and profit as null', () => {
    const json = toItemRowJson(buildItemMetrics(row(), options({ costEnabled: false })));
    expect(json['cost']).toBeNull();
    expect(json['profit']).toBeNull();
    expect(json['marginPct']).toBeNull();
  });

  it('passes the percentages through', () => {
    const json = toItemRowJson(buildItemMetrics(row(), options()));
    expect(json['marginPct']).toBe(55.6);
    expect(json['revenueSharePct']).toBe(50);
    expect(json['growthPct']).toBe(50);
  });
});
