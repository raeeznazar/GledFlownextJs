import { describe, expect, it } from 'vitest';

import { DetailCode } from '../common/validation';

import { ImportColumn, type IRawImportRow } from './import-columns';
import { buildImportLookups, mapImportRows, nameKey } from './import-rows';

const TIME_ZONE = 'Asia/Kolkata';
const NOW = new Date('2026-06-10T08:00:00Z');
const IDS = {
  category: '0190aaaa-0000-7000-8000-000000000001',
  otherCategory: '0190aaaa-0000-7000-8000-000000000002',
  subcategory: '0190aaaa-0000-7000-8000-000000000003',
  item: '0190aaaa-0000-7000-8000-000000000004',
  customer: '0190aaaa-0000-7000-8000-000000000005',
  duplicateCustomer: '0190aaaa-0000-7000-8000-000000000006',
  cash: '0190aaaa-0000-7000-8000-000000000007',
};

const lookups = buildImportLookups({
  categories: [
    { id: IDS.category, name: 'Printing' },
    { id: IDS.otherCategory, name: 'Rent' },
  ],
  subcategories: [{ id: IDS.subcategory, categoryId: IDS.category, name: 'Flex' }],
  items: [{ id: IDS.item, name: 'Banner' }],
  customers: [
    { id: IDS.customer, name: 'Asha', phone: '+919876543210' },
    { id: IDS.duplicateCustomer, name: 'Asha', phone: null },
  ],
  paymentMethods: [{ id: IDS.cash, name: 'Cash' }],
});

const row = (cells: IRawImportRow['cells'], rowNumber = 2): IRawImportRow => ({
  rowNumber,
  cells,
});

const income: IRawImportRow['cells'] = {
  [ImportColumn.Type]: 'Income',
  [ImportColumn.Date]: '2026-06-01',
  [ImportColumn.Time]: '10:30',
  [ImportColumn.Category]: 'printing',
  [ImportColumn.Quantity]: '10',
  [ImportColumn.UnitPrice]: '25.50',
  [ImportColumn.PaymentMethod]: 'CASH',
};

const expense: IRawImportRow['cells'] = {
  [ImportColumn.Type]: 'expense',
  [ImportColumn.Date]: '2026-06-01',
  [ImportColumn.Amount]: '1200.00',
  [ImportColumn.PaymentMethod]: 'Cash',
};

const map = (...rows: IRawImportRow[]): ReturnType<typeof mapImportRows> =>
  mapImportRows(rows, lookups, TIME_ZONE, NOW);

describe('mapImportRows: income', () => {
  it('resolves names case-insensitively and keeps money as decimal strings', () => {
    const { rows, errors } = map(row(income));

    expect(errors).toEqual([]);
    expect(rows[0]?.input).toMatchObject({
      type: 'income',
      categoryId: IDS.category,
      paymentMethodId: IDS.cash,
      quantity: '10',
      unitPrice: '25.50',
    });
  });

  it('reads the time in the business time zone', () => {
    const { rows } = map(row(income));

    const input = rows[0]?.input;
    expect(input && 'occurredAt' in input ? input.occurredAt?.toISOString() : null).toBe(
      '2026-06-01T05:00:00.000Z',
    );
  });

  it('resolves a subcategory within its own category', () => {
    const { rows, errors } = map(row({ ...income, [ImportColumn.Subcategory]: 'FLEX' }));

    expect(errors).toEqual([]);
    expect(rows[0]?.input).toMatchObject({ subcategoryId: IDS.subcategory });
  });

  it('rejects a subcategory that belongs to another category', () => {
    const { errors } = map(
      row({
        ...income,
        [ImportColumn.Category]: 'Rent',
        [ImportColumn.Subcategory]: 'Flex',
      }),
    );

    expect(errors).toEqual([expect.objectContaining({ column: ImportColumn.Subcategory, row: 2 })]);
  });

  it('reports an unknown category once, not again as "required"', () => {
    const { errors } = map(row({ ...income, [ImportColumn.Category]: 'Nope' }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      column: ImportColumn.Category,
      code: DetailCode.NotFoundOrInactive,
    });
  });

  it('asks for the phone when a customer name is ambiguous', () => {
    const { errors } = map(row({ ...income, [ImportColumn.Customer]: 'Asha' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Customer, code: DetailCode.Mismatch });
  });

  it('finds a customer by phone number', () => {
    const { rows, errors } = map(row({ ...income, [ImportColumn.Customer]: '9876543210' }));

    expect(errors).toEqual([]);
    expect(rows[0]?.input).toMatchObject({ customerId: IDS.customer });
  });

  it('resolves an item by name', () => {
    const { rows } = map(row({ ...income, [ImportColumn.Item]: 'banner' }));

    expect(rows[0]?.input).toMatchObject({ itemId: IDS.item });
  });

  it('rejects money with more than two decimals', () => {
    const { errors } = map(row({ ...income, [ImportColumn.UnitPrice]: '10.999' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.UnitPrice });
  });

  it('requires a quantity', () => {
    const { errors } = map(row({ ...income, [ImportColumn.Quantity]: undefined }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Quantity });
  });
});

describe('mapImportRows: expense', () => {
  it('maps an expense with only the required columns', () => {
    const { rows, errors } = map(row(expense));

    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ type: 'expense', input: { amount: '1200.00' } });
  });

  it('ignores income-only columns on an expense row', () => {
    const { errors } = map(row({ ...expense, [ImportColumn.Quantity]: 'abc' }));

    expect(errors).toEqual([]);
  });

  it('requires a positive amount', () => {
    const { errors } = map(row({ ...expense, [ImportColumn.Amount]: '0' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Amount });
  });
});

describe('mapImportRows: common rules', () => {
  it('rejects an unknown type', () => {
    const { errors } = map(row({ ...income, [ImportColumn.Type]: 'refund' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Type, code: DetailCode.InvalidFormat });
  });

  it('rejects an impossible calendar date', () => {
    const { errors } = map(row({ ...income, [ImportColumn.Date]: '2026-02-30' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Date });
  });

  it('rejects a date in the future', () => {
    const { errors } = map(row({ ...income, [ImportColumn.Date]: '2099-01-01' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Date, code: DetailCode.InFuture });
  });

  it('defaults a missing time to midday', () => {
    const { rows } = map(row({ ...expense, [ImportColumn.Time]: undefined }));

    const input = rows[0]?.input;
    expect(input && 'occurredAt' in input ? input.occurredAt?.toISOString() : null).toBe(
      '2026-06-01T06:30:00.000Z',
    );
  });

  it('uses the current time when midday today is still ahead', () => {
    const { rows, errors } = map(
      row({ ...expense, [ImportColumn.Date]: '2026-06-10', [ImportColumn.Time]: undefined }),
    );

    const input = rows[0]?.input;
    expect(errors).toEqual([]);
    expect(input && 'occurredAt' in input ? input.occurredAt?.getTime() : null).toBeLessThanOrEqual(
      NOW.getTime(),
    );
  });

  it('keeps row numbers and good rows when another row fails', () => {
    const result = map(
      row(income, 2),
      row({ ...income, [ImportColumn.Type]: 'x' }, 3),
      row(expense, 4),
    );

    expect(result.rows.map(mapped => mapped.rowNumber)).toEqual([2, 4]);
    expect(result.errors.map(error => error.row)).toEqual([3]);
  });

  it('requires a payment method exactly once', () => {
    const { errors } = map(row({ ...expense, [ImportColumn.PaymentMethod]: undefined }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ column: ImportColumn.PaymentMethod });
  });
});

describe('mapImportRows: expense template (no type column)', () => {
  const sheetRow = (over: IRawImportRow['cells'] = {}): IRawImportRow =>
    row({
      [ImportColumn.Date]: '2026-06-01',
      [ImportColumn.Category]: 'Rent',
      [ImportColumn.Amount]: '2550',
      [ImportColumn.PaymentMethod]: 'Cash',
      ...over,
    });
  const mapExpenseSheet = (...rows: IRawImportRow[]): ReturnType<typeof mapImportRows> =>
    mapImportRows(rows, lookups, TIME_ZONE, NOW, 'expense');

  it('takes the type from the sheet', () => {
    const { rows, errors } = mapExpenseSheet(sheetRow());

    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ type: 'expense', input: { amount: '2550' } });
  });

  it('accepts a blank date and leaves the time to the import', () => {
    const { rows, errors } = mapExpenseSheet(sheetRow({ [ImportColumn.Date]: undefined }));

    expect(errors).toEqual([]);
    expect(rows[0]?.input).not.toHaveProperty('occurredAt');
  });

  it('accepts a blank category', () => {
    const { errors } = mapExpenseSheet(sheetRow({ [ImportColumn.Category]: undefined }));

    expect(errors).toEqual([]);
  });

  it('reads a time written after the date, in the same cell', () => {
    const { rows } = mapExpenseSheet(sheetRow({ [ImportColumn.Date]: '2026-06-01 10:30' }));

    const input = rows[0]?.input;
    expect(input && 'occurredAt' in input ? input.occurredAt?.toISOString() : null).toBe(
      '2026-06-01T05:00:00.000Z',
    );
  });

  it('rejects a time with no date', () => {
    const { errors } = mapExpenseSheet(
      sheetRow({ [ImportColumn.Date]: undefined, [ImportColumn.Time]: '10:30' }),
    );

    expect(errors[0]).toMatchObject({ column: ImportColumn.Time });
  });

  it('rejects a subcategory that has no category', () => {
    const { errors } = mapExpenseSheet(
      sheetRow({ [ImportColumn.Category]: undefined, [ImportColumn.Subcategory]: 'Flex' }),
    );

    expect(errors).toEqual([
      expect.objectContaining({ column: ImportColumn.Subcategory, code: DetailCode.Mismatch }),
    ]);
  });

  it('rejects a row whose type contradicts the sheet', () => {
    const { errors } = mapExpenseSheet(sheetRow({ [ImportColumn.Type]: 'income' }));

    expect(errors[0]).toMatchObject({ column: ImportColumn.Type, code: DetailCode.Mismatch });
  });

  it('asks for a type when neither the sheet nor the row gives one', () => {
    const { errors } = map(sheetRow());

    expect(errors[0]).toMatchObject({ column: ImportColumn.Type, code: DetailCode.Required });
  });
});

describe('nameKey', () => {
  it('trims and lower-cases', () => {
    expect(nameKey('  Flex ')).toBe('flex');
  });
});
