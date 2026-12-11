import type { TRawHost } from '../common/db-helpers';
import { formatMoney, toDecimal, ZERO, type TDecimal } from '../transactions/money';

import { BreakdownDimension } from './constants';
import { aggregateBreakdown, type IBreakdownRow, type IWindowPair } from './repository';

/*
 * Collections (spec section 10) are NOT a table or module. Phase 1 definition, per payment method:
 *
 *   collection = SUM(non-cancelled income totals) - SUM(non-cancelled refund totals)
 *
 * dated by each transaction's own occurred_at. Every sale is assumed paid in full, so the total
 * equals net revenue. A refund is counted under the payment method it was PAID BACK through
 * (transactions.payment_method_id on the refund row; the refund form requires it and it may differ
 * from the original sale's method). It is never attributed to the original's method.
 *
 * The figures come from the same aggregation as ANL-03 (type=income / type=refund,
 * dimension=paymentMethod), so the dashboard and Analytics cannot disagree.
 */

export interface ICollectionMethod {
  readonly id: string;
  readonly name: string;
  readonly amount: TDecimal;
}

export interface ICollection {
  readonly total: TDecimal;
  readonly byPaymentMethod: readonly ICollectionMethod[];
}

/** Pure merge of the income and refund breakdowns; methods ordered by amount, then name. */
export function mergeCollection(
  income: readonly IBreakdownRow[],
  refund: readonly IBreakdownRow[],
): ICollection {
  const methods = new Map<string, { name: string; amount: TDecimal }>();
  const add = (rows: readonly IBreakdownRow[], sign: 1 | -1): void => {
    for (const row of rows) {
      if (row.key === null) {
        continue;
      }
      const entry = methods.get(row.key) ?? { name: row.label ?? row.key, amount: ZERO };
      const value = toDecimal(row.value);
      methods.set(row.key, { name: entry.name, amount: sign === 1 ? entry.amount.plus(value) : entry.amount.minus(value) });
    }
  };
  add(income, 1);
  add(refund, -1);
  const byPaymentMethod = [...methods.entries()]
    .map(([id, entry]) => ({ id, ...entry }))
    .sort((a, b) => b.amount.comparedTo(a.amount) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return {
    total: byPaymentMethod.reduce((sum, method) => sum.plus(method.amount), ZERO),
    byPaymentMethod,
  };
}

export async function getCollection(
  host: TRawHost,
  range: IWindowPair['current'],
  timeZone: string,
): Promise<ICollection> {
  const windows: IWindowPair = { current: range, previous: null };
  const base = { dimension: BreakdownDimension.PaymentMethod, categoryId: '', timeZone };
  const [income, refund] = await Promise.all([
    aggregateBreakdown(host, windows, { ...base, type: 'income' }),
    aggregateBreakdown(host, windows, { ...base, type: 'refund' }),
  ]);
  return mergeCollection(income, refund);
}

export const collectionToJson = (collection: ICollection) => ({
  total: formatMoney(collection.total),
  byPaymentMethod: collection.byPaymentMethod.map(method => ({
    paymentMethod: { id: method.id, name: method.name },
    amount: formatMoney(method.amount),
  })),
});
