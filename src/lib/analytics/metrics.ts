import { CHANGE_PCT_DECIMALS } from '../dashboard/constants';
import { buildMetric, type IMetric, type TDirection } from '../dashboard/metrics';
import { formatMoney, formatQuantity, toDecimal, ZERO, type TDecimal } from '../transactions/money';

import type { ITotalsRow } from './repository';

export { buildMetric, type IMetric };

const PERCENT = 100;

/** The shared financial definitions (spec 9A "Common metric definitions"), exact decimals. */
export interface IFigures {
  readonly grossRevenue: TDecimal;
  readonly refunds: TDecimal;
  /** grossRevenue - refunds. */
  readonly netRevenue: TDecimal;
  readonly expenses: TDecimal;
  /** netRevenue - expenses ("estimated": no cost of goods unless item cost is enabled). */
  readonly profit: TDecimal;
  readonly incomeCount: number;
}

export function computeFigures(totals: ITotalsRow): IFigures {
  const grossRevenue = toDecimal(totals.income);
  const refunds = toDecimal(totals.refund);
  const expenses = toDecimal(totals.expense);
  const netRevenue = grossRevenue.minus(refunds);
  return {
    grossRevenue,
    refunds,
    netRevenue,
    expenses,
    profit: netRevenue.minus(expenses),
    incomeCount: totals.incomeCount,
  };
}

/** (value - previous) / |previous| x 100, one decimal; null when there is no usable previous. */
export function changePercent(value: TDecimal, previous: TDecimal | null): number | null {
  if (previous === null || previous.isZero()) {
    return null;
  }
  const pct = value
    .minus(previous)
    .div(previous.abs())
    .times(PERCENT)
    .toDecimalPlaces(CHANGE_PCT_DECIMALS, 4)
    .toNumber();
  // Avoid "-0": a change that rounds to zero is 0.
  return pct === 0 ? 0 : pct;
}

/** A percentage with one decimal (share, margin); null when the denominator is zero. */
export function percentOf(part: TDecimal, whole: TDecimal): number | null {
  if (whole.isZero()) {
    return null;
  }
  const pct = part.div(whole).times(PERCENT).toDecimalPlaces(CHANGE_PCT_DECIMALS, 4).toNumber();
  return pct === 0 ? 0 : pct;
}

/** profit / netRevenue x 100; null when netRevenue = 0. */
export const marginOf = (profit: TDecimal, netRevenue: TDecimal): number | null =>
  percentOf(profit, netRevenue);

const directionOf = (value: TDecimal, previous: TDecimal): TDirection => {
  const cmp = value.comparedTo(previous);
  return cmp > 0 ? 'up' : cmp < 0 ? 'down' : 'flat';
};

export interface INumberMetric<TValue> {
  readonly value: TValue;
  readonly previous: TValue | null;
  readonly changePct: number | null;
  readonly direction: TDirection | null;
}

/** Counts and ratios (margin): value/previous stay numbers; change is relative to previous. */
export function buildNumberMetric(
  value: number | null,
  previous: number | null,
  hasComparison: boolean,
): INumberMetric<number | null> {
  if (!hasComparison || value === null || previous === null) {
    return {
      value,
      previous: hasComparison ? previous : null,
      changePct: null,
      direction: null,
    };
  }
  const current = toDecimal(String(value));
  const before = toDecimal(String(previous));
  return {
    value,
    previous,
    changePct: changePercent(current, before),
    direction: directionOf(current, before),
  };
}

/** Quantity metric: decimal strings (no trailing zeros), same change rule as money. */
export function buildQuantityMetric(
  value: TDecimal,
  previous: TDecimal | null,
): INumberMetric<string> {
  if (previous === null) {
    return { value: formatQuantity(value), previous: null, changePct: null, direction: null };
  }
  return {
    value: formatQuantity(value),
    previous: formatQuantity(previous),
    changePct: changePercent(value, previous),
    direction: directionOf(value, previous),
  };
}

/** Exact average over whole days (spec: averageDailyExpense), 2 decimals. */
export const averagePerDay = (total: TDecimal, days: number): TDecimal =>
  days > 0 ? total.div(days).toDecimalPlaces(2, 4) : ZERO;

export const money = (value: TDecimal): string => formatMoney(value);
export const negatedMoney = (value: TDecimal): string => formatMoney(value.negated());
