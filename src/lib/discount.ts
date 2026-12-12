import Decimal from "decimal.js";

export type DiscountMode = "amount" | "finalPrice";

export interface DiscountInput {
  quantity: number;
  /** Decimal string (preferred) or number. */
  unitPrice: number | string;
  mode: DiscountMode;
  /** Raw text from the discount field: the rupees off, or the agreed final price. */
  value: string;
}

export interface DiscountResult {
  /** quantity x unit price, before any discount (decimal string, 2 places). */
  subtotal: string;
  /** Rupees taken off (decimal string, 2 places). `"0.00"` when no discount is entered. */
  discount: string;
  total: string;
  /** Set when the entered value cannot be used; the totals then fall back to no discount. */
  error: string | null;
}

const MONEY_PLACES = 2;
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;
const ZERO = new Decimal(0);

const money = (value: Decimal): string => value.toFixed(MONEY_PLACES);

const toDecimal = (value: number | string): Decimal => {
  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() && parsed.gt(0) ? parsed : ZERO;
  } catch {
    return ZERO;
  }
};

/**
 * Subtotal, discount and total for the add-transaction form. Money is kept in `Decimal`
 * (never floating point) so it matches what the API stores: `total = subtotal - discount`.
 * In `finalPrice` mode the discount is derived as `subtotal - finalPrice`.
 */
export function computeDiscount({ quantity, unitPrice, mode, value }: DiscountInput): DiscountResult {
  const subtotal = toDecimal(quantity).times(toDecimal(unitPrice)).toDecimalPlaces(MONEY_PLACES);
  const none = (error: string | null): DiscountResult => ({
    subtotal: money(subtotal),
    discount: money(ZERO),
    total: money(subtotal),
    error,
  });

  const text = value.trim();
  if (text === "") return none(null);
  if (!MONEY_PATTERN.test(text)) return none("Enter an amount with up to 2 decimals");

  const entered = new Decimal(text);
  const discount = mode === "amount" ? entered : subtotal.minus(entered);
  // In amount mode the discount is never negative (the pattern forbids a sign), so a negative
  // value can only mean a final price above the subtotal.
  if (discount.lt(0)) return none("The final price cannot be more than the subtotal");
  if (discount.gt(subtotal)) return none("The discount cannot be more than the subtotal");
  return {
    subtotal: money(subtotal),
    discount: money(discount),
    total: money(subtotal.minus(discount)),
    error: null,
  };
}
