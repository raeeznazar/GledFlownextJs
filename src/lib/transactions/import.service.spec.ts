import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prepareIncome: vi.fn(),
  prepareExpense: vi.fn(),
  insertIncome: vi.fn(),
  insertExpense: vi.fn(),
  reserve: vi.fn(),
  recordAudit: vi.fn(),
  invalidate: vi.fn(),
  runIdempotent: vi.fn(),
  customerQuery: vi.fn(),
  assertNew: vi.fn(),
  lock: vi.fn(),
  record: vi.fn(),
  createMaster: vi.fn(),
  invalidateCategories: vi.fn(),
}));

vi.mock('@/prisma/db', () => {
  const rows = (data: unknown[], spy?: () => void) => ({
    select: () => {
      spy?.();
      return { limit: () => ({ all: async () => data }) };
    },
    where: () => {
      return { select: () => ({ limit: () => ({ all: async () => data }) }) };
    },
  });
  return {
    db: {
      orm: {
        public: {
          Category: rows([
            {
              id: '0190aaaa-0000-7000-8000-000000000001',
              name: 'Printing',
              status: 'active',
            },
          ]),
          Subcategory: rows([]),
          Item: rows([]),
          Customer: rows([], mocks.customerQuery),
          PaymentMethod: rows([{ id: '0190aaaa-0000-7000-8000-000000000002', name: 'Cash' }]),
        },
      },
      transaction: async (work: (tx: object) => Promise<unknown>) => work({}),
    },
  };
});
vi.mock('./transaction.service', () => ({
  prepareIncome: mocks.prepareIncome,
  prepareExpense: mocks.prepareExpense,
  insertIncome: mocks.insertIncome,
  insertExpense: mocks.insertExpense,
}));
vi.mock('./reference-number.service', () => ({
  reserveReferenceNumbers: mocks.reserve,
}));
vi.mock('./audit', () => ({ recordTransactionAudit: mocks.recordAudit }));
vi.mock('../dashboard/summary-cache', () => ({
  invalidateDashboardSummaries: mocks.invalidate,
}));
vi.mock('./idempotency.service', async importOriginal => ({
  ...(await importOriginal<typeof import('./idempotency.service')>()),
  runIdempotent: mocks.runIdempotent,
}));
vi.mock('./import-master-data', async importOriginal => ({
  ...(await importOriginal<typeof import('./import-master-data')>()),
  createNewMasterData: mocks.createMaster,
}));
vi.mock('../categories/lookup-cache', () => ({
  invalidateCategoryLookups: mocks.invalidateCategories,
}));
vi.mock('./import-dedupe', async importOriginal => ({
  ...(await importOriginal<typeof import('./import-dedupe')>()),
  assertNotAlreadyImported: mocks.assertNew,
  lockFileImport: mocks.lock,
  recordFileImport: mocks.record,
}));

import { validationFailed } from '../common/errors';
import type { IActor } from '../common/http';

import { importTransactions } from './import.service';

const ACTOR: IActor = {
  userId: 'user-1',
  permissions: ['transaction:create', 'expense:create'],
  timeZone: 'Asia/Kolkata',
};
const AUDIT = {
  actorId: 'user-1',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const HEADERS = ['type', 'date', 'category', 'quantity', 'unit_price', 'amount', 'payment_method'];

async function file(
  rows: readonly (string | null)[][],
  headers: readonly string[] = HEADERS,
  sheetName = 'Transactions',
): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(sheetName);
  sheet.addRow([...headers]);
  rows.forEach(row => sheet.addRow(row));
  return new Uint8Array(await book.xlsx.writeBuffer());
}

const incomeRow = ['income', '2026-01-15', 'Printing', '2', '10.00', null, 'Cash'];
const expenseRow = ['expense', '2026-01-15', null, null, null, '50.00', 'Cash'];

const run = async (bytes: Uint8Array, dryRun: boolean, actor: IActor = ACTOR) =>
  importTransactions(actor, AUDIT, {
    fileName: 'sales.xlsx',
    bytes,
    dryRun,
    idempotencyKey: dryRun ? null : 'key-1',
  });

describe('importTransactions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.assertNew.mockResolvedValue(undefined);
    mocks.lock.mockResolvedValue(undefined);
    mocks.record.mockResolvedValue(undefined);
    mocks.createMaster.mockResolvedValue({ categories: [], subcategories: [], customers: [] });
    mocks.prepareIncome.mockResolvedValue({ marker: 'income' });
    mocks.prepareExpense.mockResolvedValue({ marker: 'expense' });
    mocks.reserve.mockImplementation(
      async (_tx: unknown, type: string, _year: number, count: number) =>
        Array.from({ length: count }, (_, index) => `${type}-${index + 1}`),
    );
    mocks.runIdempotent.mockImplementation(
      async (_tx: unknown, _context: unknown, work: () => Promise<unknown>) => ({
        replayed: false,
        ...((await work()) as object),
      }),
    );
  });

  it('dry run validates every row but never reserves numbers, inserts or audits', async () => {
    const result = await run(await file([incomeRow, expenseRow]), true);

    expect(result.status).toBe(200);
    expect(result.data).toMatchObject({
      dryRun: true,
      totalRows: 2,
      validRows: 2,
      importedRows: 0,
      incomeRows: 1,
      expenseRows: 1,
    });
    expect(mocks.prepareIncome).toHaveBeenCalledOnce();
    expect(mocks.prepareExpense).toHaveBeenCalledOnce();
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.insertIncome).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
    expect(mocks.runIdempotent).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it('commits under an idempotency key, audits once and drops the dashboard cache', async () => {
    const result = await run(await file([incomeRow, expenseRow]), false);

    expect(result.status).toBe(201);
    expect(result.data).toMatchObject({ importedRows: 2, errorCount: 0 });
    expect(mocks.runIdempotent).toHaveBeenCalledOnce();
    expect(mocks.recordAudit.mock.calls[0]?.[2]).toMatchObject({
      action: 'transaction.imported',
      metadata: { rows: 2, income: 1, expense: 1 },
    });
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });

  it('reserves each type once and hands the numbers to the rows in file order', async () => {
    await run(await file([incomeRow, expenseRow, incomeRow]), false);

    const counts = mocks.reserve.mock.calls.map(call => [call[1], call[3]]);
    expect(counts).toEqual([
      ['income', 2],
      ['expense', 1],
    ]);
    expect(mocks.insertIncome.mock.calls.map(call => call[4])).toEqual(['income-1', 'income-2']);
    expect(mocks.insertExpense.mock.calls.map(call => call[4])).toEqual(['expense-1']);
  });

  it('validates all rows before reserving anything', async () => {
    await run(await file([incomeRow, expenseRow]), false);

    const lastPrepare = Math.max(
      ...mocks.prepareIncome.mock.invocationCallOrder,
      ...mocks.prepareExpense.mock.invocationCallOrder,
    );
    expect(mocks.reserve.mock.invocationCallOrder[0]).toBeGreaterThan(lastPrepare);
  });

  it('throws IMPORT_FAILED, reserves and inserts nothing when a row is rejected', async () => {
    mocks.prepareExpense.mockRejectedValueOnce(
      validationFailed([{ field: 'amount', code: 'OUT_OF_RANGE', message: 'Too large.' }]),
    );

    await expect(run(await file([incomeRow, expenseRow]), false)).rejects.toMatchObject({
      status: 422,
      code: 'IMPORT_FAILED',
      details: [{ row: 3, column: 'amount', code: 'OUT_OF_RANGE' }],
    });
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.insertIncome).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it('dry run returns row errors from mapping without failing the request', async () => {
    const badType = ['transfer', '2026-01-15', null, null, null, '5.00', 'Cash'];

    const result = await run(await file([incomeRow, badType]), true);

    expect(result.status).toBe(200);
    expect(result.data).toMatchObject({ validRows: 1, errorCount: 1 });
    expect(result.data.errors[0]).toMatchObject({ row: 3, column: 'type' });
  });

  it('reports a row the caller may not create instead of preparing it', async () => {
    const staff: IActor = { ...ACTOR, permissions: ['transaction:create'] };

    const result = await run(await file([incomeRow, expenseRow]), true, staff);

    expect(mocks.prepareExpense).not.toHaveBeenCalled();
    expect(result.data.errors[0]).toMatchObject({
      row: 3,
      code: 'PERMISSION_DENIED',
    });
  });

  it('rethrows an unexpected error so it becomes a 500, not a row error', async () => {
    mocks.prepareIncome.mockRejectedValueOnce(new Error('connection lost'));

    await expect(run(await file([incomeRow]), true)).rejects.toThrow('connection lost');
  });

  it('does not load customers when the file has no customer column values', async () => {
    await run(await file([incomeRow]), true);

    expect(mocks.customerQuery).not.toHaveBeenCalled();
  });

  it('loads customers when a row names one', async () => {
    const headers = [...HEADERS, 'customer'];
    await run(await file([[...incomeRow, 'Asha']], headers), true);

    expect(mocks.customerQuery).toHaveBeenCalledOnce();
  });

  it('imports the expense template (sheet "Expenses", no type column)', async () => {
    const headers = ['Date', 'Category', 'Subcategory', 'Paid To', 'Amount', 'Payment Method'];
    const bytes = await file(
      [['2026-07-26', 'Printing', null, null, '2550', 'Cash']],
      headers,
      'Expenses',
    );

    const result = await run(bytes, false);

    expect(result.data).toMatchObject({
      importedRows: 1,
      expenseRows: 1,
      incomeRows: 0,
    });
    expect(mocks.prepareExpense).toHaveBeenCalledOnce();
    expect(mocks.prepareIncome).not.toHaveBeenCalled();
  });

  describe('importing the same file twice', () => {
    it('a dry run warns when the content was already imported, and does no work', async () => {
      const { ApiError } = await import('../common/errors');
      mocks.assertNew.mockRejectedValueOnce(new ApiError(409, 'IMPORT_DUPLICATE', 'again'));

      await expect(run(await file([incomeRow]), true)).rejects.toMatchObject({
        code: 'IMPORT_DUPLICATE',
      });
      expect(mocks.prepareIncome).not.toHaveBeenCalled();
    });

    it('a real import locks the file before it validates or writes anything', async () => {
      await run(await file([incomeRow, expenseRow]), false);

      expect(mocks.lock).toHaveBeenCalledOnce();
      expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.prepareIncome.mock.invocationCallOrder[0] as number,
      );
    });

    it('a dry run never claims the file', async () => {
      await run(await file([incomeRow]), true);

      expect(mocks.lock).not.toHaveBeenCalled();
      expect(mocks.record).not.toHaveBeenCalled();
    });

    it('refuses the second upload when the claim is taken, writing nothing', async () => {
      const { ApiError } = await import('../common/errors');
      mocks.lock.mockRejectedValueOnce(new ApiError(409, 'IMPORT_DUPLICATE', 'again'));

      await expect(run(await file([incomeRow, expenseRow]), false)).rejects.toMatchObject({
        status: 409,
        code: 'IMPORT_DUPLICATE',
      });
      expect(mocks.prepareIncome).not.toHaveBeenCalled();
      expect(mocks.reserve).not.toHaveBeenCalled();
      expect(mocks.recordAudit).not.toHaveBeenCalled();
      expect(mocks.invalidate).not.toHaveBeenCalled();
    });

    it('hashes the content, so two files with the same rows share one claim', async () => {
      await run(await file([incomeRow]), false);
      await run(await file([incomeRow]), false);

      const [firstHash, secondHash] = mocks.lock.mock.calls.map(call => call[1]);
      expect(firstHash).toBe(secondHash);
    });

    it('records which transactions the import created, after writing them', async () => {
      await run(await file([incomeRow, expenseRow]), false);

      expect(mocks.record).toHaveBeenCalledWith(expect.anything(), 'user-1', expect.any(String), [
        'income-1',
        'expense-1',
      ]);
      expect(mocks.record.mock.invocationCallOrder[0]).toBeGreaterThan(
        mocks.insertExpense.mock.invocationCallOrder[0] as number,
      );
    });

    it('records nothing when the import is refused', async () => {
      mocks.prepareIncome.mockRejectedValueOnce(
        validationFailed([{ field: 'x', code: 'X', message: 'bad' }]),
      );

      await expect(run(await file([incomeRow]), false)).rejects.toMatchObject({
        status: 422,
      });
      expect(mocks.record).not.toHaveBeenCalled();
    });
  });

  describe('new categories and subcategories', () => {
    const travelRow = ['expense', '2026-01-15', 'Travel', null, null, '50.00', 'Cash'];
    const withSubcategory = [...HEADERS, 'subcategory'];
    const creator: IActor = { ...ACTOR, permissions: [...ACTOR.permissions, 'category:create'] };
    const CATEGORY_ID = '0190aaaa-0000-7000-8000-0000000000aa';
    const SUBCATEGORY_ID = '0190aaaa-0000-7000-8000-0000000000bb';

    it('reports what a dry run would create, inside the rollback', async () => {
      mocks.createMaster.mockResolvedValueOnce({
        categories: [{ id: CATEGORY_ID, name: 'Travel' }],
        subcategories: [{ id: SUBCATEGORY_ID, categoryId: CATEGORY_ID, name: 'Fuel' }],
        customers: [],
      });

      const result = await run(
        await file([[...travelRow, 'Fuel']], withSubcategory),
        true,
        creator,
      );

      expect(result.data).toMatchObject({
        errorCount: 0,
        newCategories: ['Travel'],
        newCategoryCount: 1,
        newSubcategoryCount: 1,
        newSubcategories: ['Travel › Fuel'],
      });
      expect(mocks.createMaster).toHaveBeenCalledOnce();
      expect(mocks.invalidateCategories).not.toHaveBeenCalled();
    });

    it('drops the category cache after a real import that created some', async () => {
      mocks.createMaster.mockResolvedValueOnce({
        categories: [{ id: CATEGORY_ID, name: 'Travel' }],
        subcategories: [],
        customers: [],
      });

      const result = await run(await file([travelRow]), false, creator);

      expect(result.data.newCategories).toEqual(['Travel']);
      expect(mocks.invalidateCategories).toHaveBeenCalledOnce();
    });

    it('does not touch the category cache when nothing new was created', async () => {
      await run(await file([incomeRow]), false);

      expect(mocks.invalidateCategories).not.toHaveBeenCalled();
    });

    it('refuses a missing category when the user may not create categories', async () => {
      await expect(run(await file([travelRow]), false)).rejects.toMatchObject({ status: 422 });
      expect(mocks.record).not.toHaveBeenCalled();
    });

    it('plans and reports a customer that does not exist yet', async () => {
      const headers = [...HEADERS, 'customer'];
      const creator: IActor = { ...ACTOR, permissions: [...ACTOR.permissions, 'customer:create'] };
      mocks.createMaster.mockResolvedValueOnce({
        categories: [],
        subcategories: [],
        customers: [{ id: '0190aaaa-0000-7000-8000-0000000000cc', name: 'Ravi Kumar' }],
      });

      const result = await run(await file([[...incomeRow, 'Ravi Kumar']], headers), true, creator);

      expect(result.data).toMatchObject({ errorCount: 0, newCustomers: ['Ravi Kumar'] });
    });

    it('refuses an unknown customer when the user may not create customers', async () => {
      const headers = [...HEADERS, 'customer'];

      const result = await run(await file([[...incomeRow, 'Ravi Kumar']], headers), true);

      expect(result.data.errorCount).toBe(1);
      expect(result.data.errors[0]?.message).toContain('not allowed to create customers');
    });

    it('refuses a file that would create more new records than the limit allows', async () => {
      vi.stubEnv('TRANSACTION_IMPORT_MAX_NEW_MASTER_DATA', '1');
      const creator: IActor = { ...ACTOR, permissions: [...ACTOR.permissions, 'category:create'] };
      const rows = [travelRow, ['expense', '2026-01-15', 'Rent', null, null, '5.00', 'Cash']];

      await expect(run(await file(rows), true, creator)).rejects.toMatchObject({
        status: 422,
        code: 'IMPORT_TOO_MANY_NEW_RECORDS',
      });
      expect(mocks.createMaster).not.toHaveBeenCalled();
      vi.unstubAllEnvs();
    });
  });
});
