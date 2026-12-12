const INTEGER_DIGITS = 9;

interface DecimalRule {
  /** Most digits allowed after the point (money: 2; 0 means whole numbers only, as for quantity). */
  maxDecimals: number;
  /** Whether 0 is accepted (quantity must be above 0). */
  allowZero: boolean;
}

/**
 * Checks the raw text of a numeric field. Returns a message to show under the field, or `null`
 * when the text is empty (the caller decides if empty is allowed) or valid. Only digits and one
 * decimal point pass: no signs, exponents ("1e") or separators.
 */
export function decimalInputError(text: string, { maxDecimals, allowZero }: DecimalRule): string | null {
  const value = text.trim();
  if (value === "") return null;
  const [whole = "", decimals] = value.split(".");
  if (!/^\d+$/.test(whole) || (decimals !== undefined && !/^\d+$/.test(decimals))) {
    return "Use digits only, with one decimal point at most";
  }
  if (decimals !== undefined && maxDecimals === 0) return "Enter a whole number";
  if (decimals !== undefined && decimals.length > maxDecimals) {
    return `Use up to ${maxDecimals} decimal places`;
  }
  if (whole.length > INTEGER_DIGITS) return `Use at most ${INTEGER_DIGITS} digits before the decimal point`;
  if (!allowZero && Number(value) <= 0) return "Enter a value greater than 0";
  return null;
}

/** The currency's symbol for the current locale (e.g. "₹" for INR); falls back to the code. */
export function currencySymbol(currency: string): string {
  try {
    const part = new Intl.NumberFormat("en-IN", { style: "currency", currency })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}
