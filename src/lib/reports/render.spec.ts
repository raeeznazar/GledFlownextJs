import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { sampleReport } from './fixtures';
import { renderCsv } from './render-csv';
import { renderPdf } from './render-pdf';
import { renderXlsx } from './render-xlsx';
import { summaryRows } from './summary-rows';

describe('summaryRows', () => {
  it('flattens metric objects, plain values and largestExpense', () => {
    expect(summaryRows(sampleReport.summary)).toEqual([
      ['Expenses', '158900.00', '130200.00', 22.04],
      ['Average daily expense', '6908.70', null, null],
      ['Largest expense', '42000.00 (Rent, 2026-09-05)', null, null],
    ]);
  });
});

describe('renderCsv', () => {
  const csv = renderCsv(sampleReport);
  it('has metadata, a heading per section and column headings', () => {
    expect(csv.startsWith('﻿Expense Report')).toBe(true);
    expect(csv).toContain('Currency,INR');
    expect(csv).toContain('Period,2026-09-01 to 2026-09-23');
    expect(csv).toContain('Expenses by category\r\nCategory,Amount,Share %,Change %');
    expect(csv).toContain('Expenses over time\r\nPeriod,Amount\r\n2026-09-01,4100.00');
  });
  it('guards formulas in text but keeps negative amounts numeric', () => {
    expect(csv).toContain(`"'=HYPERLINK(""x"")",-10.50`);
  });
});

describe('renderXlsx', () => {
  it('writes a summary sheet plus one sheet per section with numeric cells', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await renderXlsx(sampleReport)) as never);
    expect(workbook.worksheets.map(w => w.name)).toEqual(['Summary', 'Expenses by category', 'Expenses over time']);
    const sheet = workbook.getWorksheet('Expenses by category')!;
    expect(sheet.getRow(1).getCell(1).value).toBe('Gled Prints');
    expect(sheet.getRow(3).getCell(1).value).toContain('2026-09-01 to 2026-09-23');
    expect(sheet.getRow(6).getCell(2).value).toBe(61200);
    expect(sheet.getRow(6).getCell(1).value).toBe('Paper');
  });
});

describe('renderPdf', () => {
  it('produces a structurally valid PDF containing the report text', () => {
    const bytes = renderPdf(sampleReport);
    const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('(Expense Report)');
    expect(text).toContain('Currency: INR');
    expect(text).toContain('(61200.00)');
    expect(text).toContain('Page 1 of 1');
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
  });
  it('paginates long tables', () => {
    const rows = Array.from({ length: 120 }, (_, i) => [`Row ${i}`, '1.00']);
    const text = Buffer.from(
      renderPdf({ ...sampleReport, sections: [{ key: 'k', title: 'Long', columns: ['A', 'B'], rows }] }),
    ).toString('latin1');
    expect(text).toMatch(/Page 3 of \d+/);
  });
});
