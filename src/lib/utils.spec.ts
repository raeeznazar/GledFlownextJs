import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { formatCurrency, formatCurrencyExact, formatTime } from "./utils";

describe("formatTime", () => {
  it("formats 24-hour times as 12-hour with AM/PM", () => {
    expect(formatTime("10:30")).toBe("10:30 AM");
    expect(formatTime("13:05")).toBe("01:05 PM");
  });

  it("handles midnight and noon", () => {
    expect(formatTime("00:00")).toBe("12:00 AM");
    expect(formatTime("12:00")).toBe("12:00 PM");
  });

  it("returns an empty string for malformed input", () => {
    expect(formatTime("")).toBe("");
    expect(formatTime("abc")).toBe("");
  });
});

describe("formatCurrency", () => {
  it("formats decimal strings, Decimals and numbers alike", () => {
    expect(formatCurrency("1234.4")).toBe("₹1,234");
    expect(formatCurrency(new Decimal("1234.6"))).toBe("₹1,235");
    expect(formatCurrency(1234)).toBe("₹1,234");
  });

  it("keeps precision beyond what a JS number can hold", () => {
    const digits = formatCurrencyExact("12345678901234567.89").replace(/\D/g, "");
    expect(digits).toBe("1234567890123456789");
  });

  it("falls back to zero for unparseable input", () => {
    expect(formatCurrency("abc")).toBe("₹0");
    expect(formatCurrencyExact("")).toBe("₹0.00");
  });
});

describe("formatCurrencyExact", () => {
  it("always shows two decimals", () => {
    expect(formatCurrencyExact("50")).toBe("₹50.00");
    expect(formatCurrencyExact(49.5)).toBe("₹49.50");
    expect(formatCurrencyExact("0.125")).toBe("₹0.13");
  });
});
