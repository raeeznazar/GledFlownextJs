import { describe, expect, it } from "vitest";
import { computeDiscount } from "./discount";

const base = { quantity: 2, unitPrice: 625 };

describe("computeDiscount", () => {
  it("returns the subtotal as the total when no discount is entered", () => {
    expect(computeDiscount({ ...base, mode: "amount", value: "" })).toEqual({
      subtotal: "1250.00",
      discount: "0.00",
      total: "1250.00",
      error: null,
    });
  });

  it("subtracts a rupee discount", () => {
    const result = computeDiscount({ ...base, mode: "amount", value: "50.50" });
    expect(result).toMatchObject({ discount: "50.50", total: "1199.50", error: null });
  });

  it("derives the discount from a final price", () => {
    const result = computeDiscount({ ...base, mode: "finalPrice", value: "1200" });
    expect(result).toMatchObject({ discount: "50.00", total: "1200.00", error: null });
  });

  it("allows a free sale (discount equal to the subtotal)", () => {
    const result = computeDiscount({ ...base, mode: "finalPrice", value: "0" });
    expect(result).toMatchObject({ discount: "1250.00", total: "0.00", error: null });
  });

  it("rejects a discount above the subtotal and ignores it", () => {
    const result = computeDiscount({ ...base, mode: "amount", value: "1250.01" });
    expect(result.error).toBe("The discount cannot be more than the subtotal");
    expect(result).toMatchObject({ discount: "0.00", total: "1250.00" });
  });

  it("rejects a final price above the subtotal", () => {
    const result = computeDiscount({ ...base, mode: "finalPrice", value: "1300" });
    expect(result.error).toBe("The final price cannot be more than the subtotal");
  });

  it("rejects negative, non-numeric and over-precise input", () => {
    for (const value of ["-5", "abc", "1.234", "1e3"]) {
      const result = computeDiscount({ ...base, mode: "amount", value });
      expect(result.error).toBe("Enter an amount with up to 2 decimals");
      expect(result.total).toBe("1250.00");
    }
  });

  it("avoids floating-point drift", () => {
    const result = computeDiscount({ quantity: 3, unitPrice: 0.1, mode: "amount", value: "" });
    expect(result.subtotal).toBe("0.30");
  });

  it("treats invalid quantity or price as zero", () => {
    expect(computeDiscount({ quantity: NaN, unitPrice: 10, mode: "amount", value: "" }).subtotal).toBe(
      "0.00",
    );
  });
});
