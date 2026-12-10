import { describe, expect, it } from 'vitest';

import { sanitizeRow, safeCell, toCsvLine } from './export.service';

// Column order: Reference No, Type, Status, Date, Category, Subcategory, Item, Customer,
// Customer Phone, Payee, Quantity, Unit Price, Discount, Total, Payment Method, Recorded By,
// Refund Reason, Remarks.
const row = (over: Record<number, string>): string[] => {
  const base = Array.from({ length: 18 }, () => '');
  for (const [index, value] of Object.entries(over)) {
    base[Number(index)] = value;
  }
  return base;
};

describe('safeCell', () => {
  it('prefixes formula starters only', () => {
    expect(safeCell('=1+1')).toBe("'=1+1");
    expect(safeCell('-x')).toBe("'-x");
    expect(safeCell('plain')).toBe('plain');
  });
});

describe('sanitizeRow', () => {
  it('leaves phone numbers intact, including a leading +', () => {
    expect(sanitizeRow(row({ 8: '+91 98765-43210' }))[8]).toBe('+91 98765-43210');
    expect(sanitizeRow(row({ 8: '(044) 2345 6789' }))[8]).toBe('(044) 2345 6789');
  });

  it('still guards a phone cell that is not a phone number', () => {
    expect(sanitizeRow(row({ 8: '=HYPERLINK("x")' }))[8]).toBe(`'=HYPERLINK("x")`);
  });

  it('guards free-text columns', () => {
    const out = sanitizeRow(row({ 7: '@cmd', 9: '+payee', 16: '=reason', 17: '-note', 4: '=cat' }));
    expect([out[7], out[9], out[16], out[17], out[4]]).toEqual([
      "'@cmd",
      "'+payee",
      "'=reason",
      "'-note",
      "'=cat",
    ]);
  });

  it('never alters reference, date and numeric columns', () => {
    const out = sanitizeRow(row({ 0: '-INC', 3: '+2026', 12: '-1.00' }));
    expect([out[0], out[3], out[12]]).toEqual(['-INC', '+2026', '-1.00']);
  });
});

describe('toCsvLine', () => {
  it('quotes cells with commas, quotes and newlines and ends with CRLF', () => {
    expect(toCsvLine(['a', 'b,c', 'd"e'])).toBe('a,"b,c","d""e"\r\n');
  });
});
