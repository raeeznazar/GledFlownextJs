import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../common/errors';

import { ImportColumn } from './import-columns';
import { assertImportFile, cellText, normalizeHeader, parseImportWorkbook } from './import-parser';

const HEADERS = ['type', 'date', 'time', 'amount', 'payment_method'];

async function workbookBytes(
  rows: readonly (readonly ExcelJS.CellValue[])[],
  headers: readonly string[] = HEADERS,
  sheetName = 'Transactions',
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRow([...headers]);
  rows.forEach(row => sheet.addRow([...row]));
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

describe('cellText', () => {
  it('formats a date cell as YYYY-MM-DD', () => {
    expect(cellText(new Date(Date.UTC(2026, 0, 5)), 'date')).toBe('2026-01-05');
  });

  it('adds the time when a date cell carries one', () => {
    expect(cellText(new Date(Date.UTC(2026, 0, 5, 9, 5)), 'date')).toBe('2026-01-05 09:05');
  });

  it('formats an Excel date serial as YYYY-MM-DD', () => {
    expect(cellText(46027, 'date')).toBe('2026-01-05');
  });

  it('formats a day fraction as HH:mm', () => {
    expect(cellText(0.75, 'time')).toBe('18:00');
  });

  it('keeps a number as plain text without float noise', () => {
    expect(cellText(1200.5, 'text')).toBe('1200.5');
  });

  it('reads the result of a formula', () => {
    expect(cellText({ formula: 'A1*2', result: 20 }, 'text')).toBe('20');
  });

  it('reads rich text', () => {
    expect(cellText({ richText: [{ text: 'Cash ' }, { text: 'sale' }] }, 'text')).toBe('Cash sale');
  });

  it('returns an empty string for a blank cell', () => {
    expect(cellText(null, 'text')).toBe('');
  });
});

describe('normalizeHeader', () => {
  it('treats spaces, dashes and case as the same column', () => {
    expect(normalizeHeader(' Unit Price ')).toBe(ImportColumn.UnitPrice);
    expect(normalizeHeader('unit-price')).toBe(ImportColumn.UnitPrice);
  });
});

describe('assertImportFile', () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]);

  it('accepts a real workbook, whatever the extension case', async () => {
    const bytes = await workbookBytes([['income', '2026-01-05', null, 10, 'Cash']]);

    expect(() => assertImportFile('Sales.XLSX', bytes)).not.toThrow();
  });

  it('rejects zip-signed bytes that have no central directory', () => {
    expect(() => assertImportFile('a.xlsx', zip)).toThrow(ApiError);
  });

  it.each(['sales.csv', 'sales.xls', 'sales'])('rejects %s by extension', name => {
    expect(() => assertImportFile(name, zip)).toThrow(ApiError);
  });

  it('rejects content that is not a zip archive', () => {
    expect(() => assertImportFile('a.xlsx', new Uint8Array([1, 2, 3, 4]))).toThrow(ApiError);
  });

  it('rejects an empty file', () => {
    expect(() => assertImportFile('a.xlsx', new Uint8Array())).toThrow(ApiError);
  });
});

describe('parseImportWorkbook', () => {
  it('returns only non-empty rows with their worksheet row numbers', async () => {
    const bytes = await workbookBytes([
      ['income', new Date(Date.UTC(2026, 0, 5)), null, 10, 'Cash'],
      [null, null, null, null, null],
      ['expense', '2026-01-06', '09:15', 20.5, 'UPI'],
    ]);

    const { rows } = await parseImportWorkbook(bytes);

    expect(rows.map(row => row.rowNumber)).toEqual([2, 4]);
    expect(rows[0]?.cells).toEqual({
      type: 'income',
      date: '2026-01-05',
      amount: '10',
      payment_method: 'Cash',
    });
    expect(rows[1]?.cells).toMatchObject({ time: '09:15', amount: '20.5' });
  });

  it('reads the expense template: no type column, "Paid To" is the payee', async () => {
    const headers = [
      'Date',
      'Category',
      'Subcategory',
      'Paid To',
      'Amount',
      'Payment Method',
      'Remarks',
    ];
    const bytes = await workbookBytes(
      [['2026-07-26', 'Machine Repairing', null, 'Raju', 2550, 'Cash', null]],
      headers,
      'Expenses',
    );

    const parsed = await parseImportWorkbook(bytes);

    expect(parsed.sheetType).toBe('expense');
    expect(parsed.rows[0]?.cells).toEqual({
      date: '2026-07-26',
      category: 'Machine Repairing',
      payee: 'Raju',
      amount: '2550',
      payment_method: 'Cash',
    });
  });

  it.each([
    ['Income', 'income'],
    ['expenses ', 'expense'],
    ['Transactions', null],
  ])('infers the type from the sheet name "%s"', async (sheetName, expected) => {
    const bytes = await workbookBytes(
      [['2026-01-05', 10, 'Cash']],
      ['date', 'amount', 'payment_method'],
      sheetName,
    );

    expect((await parseImportWorkbook(bytes)).sheetType).toBe(expected);
  });

  it('keeps a time that sits in the date cell', async () => {
    const bytes = await workbookBytes(
      [[new Date(Date.UTC(2026, 0, 5, 14, 30)), 10, 'Cash']],
      ['date', 'amount', 'payment_method'],
    );

    expect((await parseImportWorkbook(bytes)).rows[0]?.cells.date).toBe('2026-01-05 14:30');
  });

  it('rejects a file missing the payment method column', async () => {
    const bytes = await workbookBytes([['income', '2026-01-05']], ['type', 'date']);

    await expect(parseImportWorkbook(bytes)).rejects.toThrow(/payment_method/);
  });

  it('rejects a file with no data rows', async () => {
    await expect(parseImportWorkbook(await workbookBytes([]))).rejects.toThrow(ApiError);
  });

  it('rejects more rows than the configured maximum', async () => {
    vi.stubEnv('TRANSACTION_IMPORT_MAX_ROWS', '2');
    const row = ['expense', '2026-01-06', null, 5, 'Cash'];
    const bytes = await workbookBytes([row, row, row]);

    await expect(parseImportWorkbook(bytes)).rejects.toMatchObject({
      code: 'IMPORT_TOO_MANY_ROWS',
    });
    vi.unstubAllEnvs();
  });

  it('wraps a corrupt workbook in a friendly error', async () => {
    const corrupt = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 9, 9, 9]);

    await expect(parseImportWorkbook(corrupt)).rejects.toMatchObject({
      code: 'IMPORT_FILE_INVALID',
    });
  });
});
