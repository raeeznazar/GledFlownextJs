import Decimal from 'decimal.js';

// Round half-up to the requested decimal places (spec 5.2). Local clone: no global state change.
const MoneyDecimal = Decimal.clone({ rounding: Decimal.ROUND_HALF_UP, precision: 40 });

export type TDecimal = InstanceType<typeof MoneyDecimal>;

const MONEY_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
const QUANTITY_PATTERN = /^\d{1,9}(\.\d{1,3})?$/;

export const MONEY_SCALE = 2;
export const QUANTITY_SCALE = 3;

export const toDecimal = (value: string): TDecimal => new MoneyDecimal(value);

export const ZERO = new MoneyDecimal(0);

export const isValidMoneyString = (value: string): boolean => MONEY_PATTERN.test(value);

export const isValidQuantityString = (value: string): boolean => QUANTITY_PATTERN.test(value);

/** Money as a JSON decimal string with exactly two decimals. */
export const formatMoney = (value: string | TDecimal): string =>
  new MoneyDecimal(value).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP).toFixed(MONEY_SCALE);

/** Quantity as a decimal string without trailing zeros ("30", "2.5"). */
export const formatQuantity = (value: string | TDecimal): string =>
  new MoneyDecimal(value).toDecimalPlaces(QUANTITY_SCALE, Decimal.ROUND_HALF_UP).toFixed();

export interface IIncomeAmounts {
  readonly subtotal: TDecimal;
  readonly total: TDecimal;
}

/** subtotal = quantity x unitPrice; total = subtotal - discount. Server-authoritative. */
export function calculateIncome(
  quantity: string,
  unitPrice: string,
  discountAmount: string,
): IIncomeAmounts {
  const subtotal = toDecimal(quantity)
    .mul(toDecimal(unitPrice))
    .toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const total = subtotal.minus(toDecimal(discountAmount));
  return { subtotal, total };
}
