import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/prisma/db', () => {
  const names = (rows: string[]) => ({
    where: () => ({
      select: () => ({
        orderBy: () => ({ limit: () => ({ all: async () => rows.map(name => ({ name })) }) }),
      }),
    }),
  });
  return {
    db: {
      orm: {
        public: {
          Category: names(['Machine Repairing', 'Rent']),
          PaymentMethod: names(['Cash', 'UPI']),
        },
      },
    },
  };
});

import { IMPORT_TEMPLATES } from './import-columns';
import { parseImportWorkbook } from './import-parser';
import { buildImportTemplate } from './import-template';

async function open(kind: 'expense' | 'income'): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await buildImportTemplate(kind)) as never);
  return workbook;
}

describe('buildImportTemplate', () => {
  it.each(['expense', 'income'] as const)('puts the %s columns on the first sheet', async kind => {
    const workbook = await open(kind);

    const first = workbook.worksheets[0];
    expect(first?.name).toBe(IMPORT_TEMPLATES[kind].sheetName);
    expect((first?.getRow(1).values as string[]).slice(1)).toEqual(IMPORT_TEMPLATES[kind].headers);
  });

  it('matches the expense sample layout exactly', async () => {
    const workbook = await open('expense');

    expect((workbook.worksheets[0]?.getRow(1).values as string[]).slice(1)).toEqual([
      'Date',
      'Category',
      'Subcategory',
      'Paid To',
      'Amount',
      'Payment Method',
      'Remarks',
    ]);
  });

  it('leaves the data area empty so sample rows can never be imported by accident', async () => {
    const workbook = await open('income');

    expect(workbook.worksheets[0]?.rowCount).toBe(1);
  });

  it('lists the active categories and payment methods', async () => {
    const workbook = await open('expense');

    const lists = workbook.getWorksheet('Valid values');
    expect(lists?.getColumn(1).values).toContain('Machine Repairing');
    expect(lists?.getColumn(2).values).toContain('UPI');
  });

  it.each(['expense', 'income'] as const)(
    'is accepted by the parser once a row is filled in (%s)',
    async kind => {
      const workbook = await open(kind);
      const sheet = workbook.worksheets[0];
      const headers = IMPORT_TEMPLATES[kind].headers;
      sheet?.addRow(headers.map(header => (header === 'Payment Method' ? 'Cash' : null)));
      const bytes = new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);

      const parsed = await parseImportWorkbook(bytes);

      expect(parsed.sheetType).toBe(kind);
      expect(parsed.rows[0]?.cells).toEqual({ payment_method: 'Cash' });
    },
  );
});
