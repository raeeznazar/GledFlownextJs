import { describe, expect, it } from "vitest";

import { isPhoneUniqueViolation } from "./errors";
import {
  customerCreateSchema,
  customerListQuerySchema,
  customerUpdateSchema,
  parseCustomerId,
} from "./schemas";

describe("customer schemas", () => {
  it("trims the name and enforces 2-100 characters", () => {
    expect(customerCreateSchema.parse({ name: "  Anu Joseph " }).name).toBe(
      "Anu Joseph",
    );
    expect(customerCreateSchema.safeParse({ name: " a " }).success).toBe(false);
    expect(
      customerCreateSchema.safeParse({ name: "x".repeat(101) }).success,
    ).toBe(false);
    expect(customerCreateSchema.safeParse({}).success).toBe(false);
  });

  it("normalizes phone to E.164 (+91 for 10 digits) and rejects junk", () => {
    expect(
      customerCreateSchema.parse({ name: "Anu", phone: "9847011111" }).phone,
    ).toBe("+919847011111");
    expect(
      customerCreateSchema.parse({ name: "Anu", phone: "+1 415 555 2671" })
        .phone,
    ).toBe("+14155552671");
    expect(
      customerCreateSchema.parse({ name: "Anu", phone: null }).phone,
    ).toBeNull();
    expect(
      customerCreateSchema.parse({ name: "Anu", phone: "  " }).phone,
    ).toBeNull();
    expect(
      customerCreateSchema.safeParse({ name: "Anu", phone: "12345" }).success,
    ).toBe(false);
  });

  it("lowercases email, accepts null/blank, rejects invalid", () => {
    expect(
      customerCreateSchema.parse({ name: "Anu", email: "A@B.com" }).email,
    ).toBe("a@b.com");
    expect(
      customerCreateSchema.parse({ name: "Anu", email: "" }).email,
    ).toBeNull();
    expect(
      customerCreateSchema.safeParse({ name: "Anu", email: "nope" }).success,
    ).toBe(false);
  });

  it("trims company, clears it when blank and caps its length", () => {
    expect(
      customerCreateSchema.parse({ name: "Anu", company: "  Acme  " }).company,
    ).toBe("Acme");
    expect(customerUpdateSchema.parse({ company: "" }).company).toBeNull();
    expect(
      customerCreateSchema.safeParse({ name: "Anu", company: "x".repeat(121) })
        .success,
    ).toBe(false);
  });

  it("rejects server-owned and unknown fields and non-string notes", () => {
    for (const extra of [
      "id",
      "status",
      "createdAt",
      "updatedAt",
      "createdBy",
      "updatedBy",
      "businessId",
    ]) {
      expect(
        customerCreateSchema.safeParse({ name: "Anu", [extra]: "x" }).success,
      ).toBe(false);
      expect(customerUpdateSchema.safeParse({ [extra]: "x" }).success).toBe(
        false,
      );
    }
    expect(
      customerCreateSchema.safeParse({ name: "Anu", notes: { a: 1 } }).success,
    ).toBe(false);
  });

  it("requires at least one field on update but keeps explicit nulls", () => {
    expect(customerUpdateSchema.safeParse({}).success).toBe(false);
    expect(customerUpdateSchema.parse({ phone: null })).toEqual({
      phone: null,
    });
  });

  it("applies list defaults and bounds", () => {
    expect(customerListQuerySchema.parse({ bogus: "1" })).toEqual({
      page: 1,
      limit: 20,
      status: "active",
      sortBy: "name",
      sortOrder: "asc",
    });
    expect(customerListQuerySchema.safeParse({ search: "a" }).success).toBe(
      false,
    );
    expect(customerListQuerySchema.safeParse({ limit: "101" }).success).toBe(
      false,
    );
    expect(customerListQuerySchema.safeParse({ sortBy: "email" }).success).toBe(
      false,
    );
  });

  it("parses ids as UUIDs", () => {
    expect(() => parseCustomerId("nope")).toThrow();
    const id = "0190a1c2-3b4d-7e5f-8a6b-1c2d3e4f5a6b";
    expect(parseCustomerId(id.toUpperCase())).toBe(id);
  });
});

describe("isPhoneUniqueViolation", () => {
  it("recognises only the phone unique index", () => {
    expect(
      isPhoneUniqueViolation(
        new Error(
          'duplicate key value violates unique constraint "customers_phone_unique_cb597716"',
        ),
      ),
    ).toBe(true);
    expect(
      isPhoneUniqueViolation(
        new Error(
          'duplicate key value violates unique constraint "items_name_lower_unique"',
        ),
      ),
    ).toBe(false);
    expect(isPhoneUniqueViolation(new Error("connection reset"))).toBe(false);
  });
});
