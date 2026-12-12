import { describe, expect, it } from "vitest";
import { EMAIL_MAX_LENGTH, isValidEmail, sanitizeFreeText } from "@/lib/text-input";

describe("sanitizeFreeText", () => {
  it("removes spaces and line breaks at the start", () => {
    expect(sanitizeFreeText("   hello", 50)).toBe("hello");
    expect(sanitizeFreeText("\n hello", 50)).toBe("hello");
  });

  it("allows two spaces in a row but not three or more", () => {
    expect(sanitizeFreeText("a  b", 50)).toBe("a  b");
    expect(sanitizeFreeText("a   b", 50)).toBe("a  b");
    expect(sanitizeFreeText("a       b", 50)).toBe("a  b");
  });

  it("keeps a single trailing space so the user can keep typing", () => {
    expect(sanitizeFreeText("hello ", 50)).toBe("hello ");
  });

  it("cuts text longer than the limit", () => {
    expect(sanitizeFreeText("x".repeat(30), 20)).toHaveLength(20);
  });

  it("returns an empty string for only spaces", () => {
    expect(sanitizeFreeText("     ", 50)).toBe("");
  });
});

describe("isValidEmail", () => {
  it.each(["a@b.com", "first.last@shop.co.in", "x+tag@mail.example.org"])("accepts %s", (v) => {
    expect(isValidEmail(v)).toBe(true);
  });

  it.each(["", "abc", "a@b", "a@b.", "a@.com", "a b@c.com", "a@@b.com", "a@b..com"])(
    "rejects %j",
    (v) => {
      expect(isValidEmail(v)).toBe(false);
    }
  );

  it("rejects an address longer than the limit", () => {
    expect(isValidEmail(`${"a".repeat(EMAIL_MAX_LENGTH)}@b.com`)).toBe(false);
  });
});
