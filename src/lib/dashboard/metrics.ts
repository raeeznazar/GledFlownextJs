import { formatMoney, toDecimal, type TDecimal } from '../transactions/money';

import { CHANGE_PCT_DECIMALS } from './constants';

export type TDirection = 'up' | 'down' | 'flat';

export interface IMetric {
  readonly value: string;
  readonly previous: string | null;
  readonly changePct: number | null;
  readonly direction: TDirection | null;
}

/**
 * value / previous / changePct / direction. All money math is exact (decimal.js); only the final
 * percentage, rounded to one decimal, becomes a number. With no comparison (previous === null)
 * the comparison fields are null, never fabricated zeros.
 */
export function buildMetric(value: TDecimal, previous: TDecimal | null): IMetric {
  if (previous === null) {
    return { value: formatMoney(value), previous: null, changePct: null, direction: null };
  }
  const cmp = value.comparedTo(previous);
  const direction: TDirection = cmp > 0 ? 'up' : cmp < 0 ? 'down' : 'flat';
  const changePct = previous.isZero()
    ? null
    : value.minus(previous).div(previous.abs()).times(100).toDecimalPlaces(CHANGE_PCT_DECIMALS, 4).toNumber();
  return {
    value: formatMoney(value),
    previous: formatMoney(previous),
    // Avoid "-0": a change that rounds to zero is 0.
    changePct: changePct === 0 ? 0 : changePct,
    direction,
  };
}

export const sum = (values: readonly string[]): TDecimal =>
  values.reduce((acc, current) => acc.plus(toDecimal(current)), toDecimal('0'));
