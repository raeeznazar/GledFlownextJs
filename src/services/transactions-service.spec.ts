import { describe, expect, it, vi } from "vitest";

vi.mock("@/services/api/axios", () => ({ api: {} }));

import {
  buildOccurredAt,
  filenameFromDisposition,
  importFileError,
  toCreateBody,
  type CreateTransactionInput,
} from "./transactions-service";

const input: CreateTransactionInput = {
  type: "income",
  categoryId: "cat",
  paymentMethodId: "pay",
  date: "2026-12-12",
  time: "10:30:15",
  quantity: 2,
  unitPrice: "625",
  discountAmount: "50.00",
  amount: "1200.00",
  printBill: true,
};

describe("buildOccurredAt", () => {
  it("keeps the local date and time and adds an offset", () => {
    expect(buildOccurredAt("2026-12-12", "10:30:15")).toMatch(
      /^2026-12-12T10:30:15[+-]\d{2}:\d{2}$/,
    );
  });

  it("adds :00 seconds to an HH:mm time", () => {
    expect(buildOccurredAt("2026-12-12", "10:30")).toMatch(/^2026-12-12T10:30:00[+-]/);
  });
});

describe("toCreateBody", () => {
  it("sends quantity, unit price and discount for an income", () => {
    expect(toCreateBody(input)).toMatchObject({
      type: "income",
      quantity: "2",
      unitPrice: "625",
      discountAmount: "50.00",
      customerId: null,
      subcategoryId: null,
      remarks: null,
      printBill: true,
    });
  });

  it("sends the chosen catalogue item, or null without one", () => {
    expect(toCreateBody({ ...input, itemId: "item-1" })).toMatchObject({ itemId: "item-1" });
    expect(toCreateBody(input)).toMatchObject({ itemId: null });
  });

  it("sends only the amount for an expense", () => {
    const body = toCreateBody({ ...input, type: "expense" });
    expect(body).toMatchObject({ type: "expense", amount: "1200.00" });
    expect(body).not.toHaveProperty("discountAmount");
    expect(body).not.toHaveProperty("quantity");
  });

  it("sends the payee for an expense, or null without one", () => {
    expect(toCreateBody({ ...input, type: "expense", payeeName: "Landlord" })).toMatchObject({
      payeeName: "Landlord",
    });
    expect(toCreateBody({ ...input, type: "expense" })).toMatchObject({ payeeName: null });
  });

  it("does not send a payee for an income", () => {
    expect(toCreateBody({ ...input, payeeName: "Landlord" })).not.toHaveProperty("payeeName");
  });

  it("sends a null category for an expense without one", () => {
    const withoutCategory: CreateTransactionInput = { ...input, categoryId: undefined };
    expect(toCreateBody({ ...withoutCategory, type: "expense" })).toMatchObject({
      categoryId: null,
      subcategoryId: null,
    });
  });
});

describe("importFileError", () => {
  it("accepts an .xlsx file of normal size", () => {
    expect(importFileError({ name: "Sales.XLSX", size: 1024 })).toBeNull();
  });

  it.each(["sales.csv", "sales.xls", "sales"])("rejects %s", (name) => {
    expect(importFileError({ name, size: 1024 })).toMatch(/Excel/);
  });

  it("rejects an empty file", () => {
    expect(importFileError({ name: "a.xlsx", size: 0 })).toMatch(/empty/);
  });

});

describe("filenameFromDisposition", () => {
  it("reads a quoted file name", () => {
    expect(filenameFromDisposition('attachment; filename="template.xlsx"')).toBe("template.xlsx");
  });

  it("returns null when there is no header or no file name", () => {
    expect(filenameFromDisposition(undefined)).toBeNull();
    expect(filenameFromDisposition("attachment")).toBeNull();
  });
});
