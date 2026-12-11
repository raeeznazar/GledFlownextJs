import { toZonedIso } from '../transactions/date-range';
import { formatMoney, toDecimal, ZERO, type TDecimal } from '../transactions/money';

import { DayClosingStatus } from './constants';

export interface IExpectedMethod {
  readonly paymentMethodId: string;
  readonly paymentMethod: string;
  /** Immutable code; absent on methods rebuilt from a stored snapshot. */
  readonly paymentMethodCode?: string;
  readonly expectedAmount: TDecimal;
}

interface IClosingRow {
  readonly id: string;
  readonly closingDate: string;
  readonly businessTimezone: string;
  readonly expectedCash: string;
  readonly actualCash: string;
  readonly cashVariance: string;
  readonly varianceReason: string | null;
  readonly closedAt: Date;
  /** Required by the FK; typed nullable because the ORM types every to-one include that way. */
  readonly closedBy: { readonly id: string; readonly name: string } | null;
  readonly methodTotals: ReadonlyArray<{
    readonly paymentMethodId: string;
    readonly paymentMethodName: string;
    readonly expectedAmount: string;
  }>;
}

/** Deterministic display order shared by the live preview and the stored snapshot. */
export const sortMethods = <TItem extends { paymentMethod: string; paymentMethodId: string }>(
  methods: readonly TItem[],
): TItem[] =>
  [...methods].sort(
    (a, b) =>
      a.paymentMethod.toLowerCase().localeCompare(b.paymentMethod.toLowerCase()) ||
      a.paymentMethodId.localeCompare(b.paymentMethodId),
  );

const methodsJson = (methods: readonly IExpectedMethod[]) =>
  sortMethods(methods).map(method => ({
    paymentMethodId: method.paymentMethodId,
    paymentMethod: method.paymentMethod,
    expectedAmount: formatMoney(method.expectedAmount),
  }));

export const sumExpected = (methods: readonly IExpectedMethod[]): TDecimal =>
  methods.reduce((sum, method) => sum.plus(method.expectedAmount), ZERO);

const closedByJson = (row: IClosingRow) =>
  row.closedBy ? { id: row.closedBy.id, name: row.closedBy.name } : null;

/** A stored snapshot, exactly as saved (never recalculated). */
export function toClosedJson(row: IClosingRow, currency: string): Record<string, unknown> {
  const methods: IExpectedMethod[] = row.methodTotals.map(total => ({
    paymentMethodId: total.paymentMethodId,
    paymentMethod: total.paymentMethodName,
    expectedAmount: toDecimal(total.expectedAmount),
  }));
  return {
    id: row.id,
    closingDate: row.closingDate,
    status: DayClosingStatus.Closed,
    isClosed: true,
    currency,
    timezone: row.businessTimezone,
    expectedByPaymentMethod: methodsJson(methods),
    expectedTotal: formatMoney(sumExpected(methods)),
    cashReconciliation: {
      expectedCash: formatMoney(row.expectedCash),
      actualCash: formatMoney(row.actualCash),
      variance: formatMoney(row.cashVariance),
      varianceReason: row.varianceReason,
    },
    closedBy: closedByJson(row),
    closedAt: toZonedIso(row.closedAt, row.businessTimezone),
  };
}

/** DAY-01 list item (compact: no currency/timezone repeated per row). */
export function toListItemJson(row: IClosingRow): Record<string, unknown> {
  const methods: IExpectedMethod[] = row.methodTotals.map(total => ({
    paymentMethodId: total.paymentMethodId,
    paymentMethod: total.paymentMethodName,
    expectedAmount: toDecimal(total.expectedAmount),
  }));
  return {
    id: row.id,
    closingDate: row.closingDate,
    status: DayClosingStatus.Closed,
    expectedCash: formatMoney(row.expectedCash),
    actualCash: formatMoney(row.actualCash),
    cashVariance: formatMoney(row.cashVariance),
    varianceReason: row.varianceReason,
    expectedTotal: formatMoney(sumExpected(methods)),
    expectedByPaymentMethod: methodsJson(methods),
    closedBy: closedByJson(row),
    closedAt: toZonedIso(row.closedAt, row.businessTimezone),
  };
}

export function toOpenJson(
  date: string,
  currency: string,
  timeZone: string,
  methods: readonly IExpectedMethod[],
  expectedCash: TDecimal,
): Record<string, unknown> {
  return {
    closingDate: date,
    status: DayClosingStatus.Open,
    isClosed: false,
    currency,
    timezone: timeZone,
    expectedByPaymentMethod: methodsJson(methods),
    expectedTotal: formatMoney(sumExpected(methods)),
    cashReconciliation: {
      expectedCash: formatMoney(expectedCash),
      actualCash: null,
      variance: null,
      varianceReason: null,
    },
  };
}
