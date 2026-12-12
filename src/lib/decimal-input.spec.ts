import { describe, expect, it } from "vitest";
import { currencySymbol, decimalInputError } from "./decimal-input";

const money = { maxDecimals: 2, allowZero: true };
const quantity = { maxDecimals: 0, allowZero: false };

describe("decimalInputError", () => {
  it("accepts empty text, integers and decimals within the limit", () => {
    expect(decimalInputError("", money)).toBeNull();
    expect(decimalInputError("50", money)).toBeNull();
    expect(decimalInputError("50.25", money)).toBeNull();
    expect(decimalInputError("12", quantity)).toBeNull();
  });

  it.each(["e", "1e", "1e5", "-1", "+1", "1.", ".5", "1,5", "1.234", "abc", "1 2"])("rejects %s", (text) => {
    expect(decimalInputError(text, money)).not.toBeNull();
  });

  it("gives each failure its own message", () => {
    expect(decimalInputError("3333333333.33", money)).toMatch(/at most 9 digits/);
    expect(decimalInputError("1.234", money)).toBe("Use up to 2 decimal places");
    expect(decimalInputError("1e5", money)).toMatch(/digits only/);
  });

  it("rejects decimals for a whole-number quantity", () => {
    expect(decimalInputError("1.5", quantity)).toBe("Enter a whole number");
  });

  it("rejects zero only when it is not allowed", () => {
    expect(decimalInputError("0", money)).toBeNull();
    expect(decimalInputError("0", quantity)).toMatch(/greater than 0/);
  });
});

describe("currencySymbol", () => {
  it("returns the symbol, and the code for an unknown currency", () => {
    expect(currencySymbol("INR")).toBe("₹");
    expect(currencySymbol("??")).toBe("??");
  });
});
