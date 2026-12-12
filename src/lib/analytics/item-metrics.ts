import { formatMoney, formatQuantity, toDecimal, type TDecimal } from '../transactions/money';

import { UNASSIGNED_ITEM_LABEL } from './constants';
import { changePercent, marginOf, percentOf } from './metrics';
import type { IItemAggregateRow } from './repository';

/** One computed row of the item table (ANL-04) / headline numbers (ANL-05). */
export interface IItemMetrics {
  readonly itemId: string | null;
  readonly name: string;
  readonly itemType: string | null;
  readonly category: string | null;
  readonly quantity: TDecimal;
  readonly quantityPrev: TDecimal;
  readonly netRevenue: TDecimal;
  readonly netRevenuePrev: TDecimal;
  /** null when item cost is unavailable (disabled, no item, or incomplete snapshots). */
  readonly cost: TDecimal | null;
  readonly costPrev: TDecimal | null;
  readonly profit: TDecimal | null;
  readonly profitPrev: TDecimal | null;
  readonly marginPct: number | null;
  readonly revenueSharePct: number | null;
  readonly growthPct: number | null;
}

export interface IItemMetricsOptions {
  /** [D-15] gate: false -> cost, profit and margin are always null. */
  readonly costEnabled: boolean;
  readonly hasComparison: boolean;
  /** Net revenue of the whole range (ANL-01), the denominator of revenueSharePct. */
  readonly totalNetRevenue: TDecimal;
}

/**
 * Cost is only reported when every income row of the item in the window carries a unit_cost
 * snapshot; a partial sum would understate cost and overstate profit. Never backfilled.
 */
const costOf = (
  enabled: boolean,
  itemId: string | null,
  uncosted: number,
  cost: string,
): TDecimal | null => (enabled && itemId !== null && uncosted === 0 ? toDecimal(cost) : null);

export function buildItemMetrics(
  row: IItemAggregateRow,
  options: IItemMetricsOptions,
): IItemMetrics {
  const netRevenue = toDecimal(row.gross).minus(toDecimal(row.refund));
  const netRevenuePrev = toDecimal(row.grossPrev).minus(toDecimal(row.refundPrev));
  const cost = costOf(options.costEnabled, row.itemId, row.uncostedRows, row.cost);
  const costPrev = costOf(options.costEnabled, row.itemId, row.uncostedRowsPrev, row.costPrev);
  const profit = cost === null ? null : netRevenue.minus(cost);
  const profitPrev = costPrev === null ? null : netRevenuePrev.minus(costPrev);
  return {
    itemId: row.itemId,
    name: row.name ?? UNASSIGNED_ITEM_LABEL,
    itemType: row.itemType,
    category: row.categoryName,
    quantity: toDecimal(row.quantity),
    quantityPrev: toDecimal(row.quantityPrev),
    netRevenue,
    netRevenuePrev,
    cost,
    costPrev,
    profit,
    profitPrev,
    marginPct: profit === null ? null : marginOf(profit, netRevenue),
    revenueSharePct: percentOf(netRevenue, options.totalNetRevenue),
    growthPct: options.hasComparison ? changePercent(netRevenue, netRevenuePrev) : null,
  };
}

const moneyOrNull = (value: TDecimal | null): string | null =>
  value === null ? null : formatMoney(value);

/** Wire shape of one ANL-04 row. */
export interface IItemRowJson {
  readonly item: {
    readonly id: string | null;
    readonly name: string;
    readonly itemType: string | null;
    readonly category: string | null;
  };
  readonly quantity: string;
  readonly netRevenue: string;
  readonly cost: string | null;
  readonly profit: string | null;
  readonly marginPct: number | null;
  readonly revenueSharePct: number | null;
  readonly growthPct: number | null;
}

export function toItemRowJson(metrics: IItemMetrics): IItemRowJson {
  return {
    item: {
      id: metrics.itemId,
      name: metrics.name,
      itemType: metrics.itemType,
      category: metrics.category,
    },
    quantity: formatQuantity(metrics.quantity),
    netRevenue: formatMoney(metrics.netRevenue),
    cost: moneyOrNull(metrics.cost),
    profit: moneyOrNull(metrics.profit),
    marginPct: metrics.marginPct,
    revenueSharePct: metrics.revenueSharePct,
    growthPct: metrics.growthPct,
  };
}
