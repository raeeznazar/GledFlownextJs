import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { POST as importPost } from './route';
import { GET as templateGet } from './template/route';

// Integration: real database + real JWT sessions. Requires a MIGRATED and SEEDED *test*
// database (npm run seed; npx tsx src/prisma/seed-txn-fixtures.ts). Refuses to run elsewhere.
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('transactions-import', databaseUrl, describe);

const URL_BASE = 'http://localhost/api/transactions/import';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEADERS = [
  'type', 'date', 'time', 'category', 'subcategory', 'item', 'customer',
  'quantity', 'unit_price', 'discount', 'amount', 'payee', 'payment_method', 'remarks',
];

type TRow = Partial<Record<(typeof HEADERS)[number], string>>;

async function workbook(rows: readonly TRow[]): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Transactions');
  sheet.addRow(HEADERS);
  rows.forEach(row => sheet.addRow(HEADERS.map(header => row[header] ?? null)));
  return new Uint8Array(await book.xlsx.writeBuffer());
}

SUITE('Transactions bulk import (TXN-09, TXN-10)', () => {
  const tag = randomUUID().slice(0, 8);
  const remarks = `imp-${tag}`;
  let token = '';

  const incomeRow = (over: TRow = {}): TRow => ({
    type: 'income', date: '2026-01-15', time: '10:30', category: 'Printing',
    subcategory: 'Color Printing', item: 'A4 Color Print', quantity: '10',
    unit_price: '15.00', discount: '5.00', payment_method: 'Cash', remarks, ...over,
  });
  const expenseRow = (over: TRow = {}): TRow => ({
    type: 'expense', date: '2026-01-15', category: 'Supplies', amount: '3200.00',
    payee: 'Kerala Paper Traders', payment_method: 'Cash', remarks, ...over,
  });

  async function upload(
    bytes: Uint8Array,
    options: { query?: string; key?: string | null; name?: string; auth?: boolean } = {},
  ): Promise<{ status: number; json: any; headers: Headers }> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const form = new FormData();
    form.set('file', new File([bytes as BlobPart], options.name ?? 'sales.xlsx', { type: XLSX_TYPE }));
    const headers: Record<string, string> = {};
    if (options.auth !== false) headers['authorization'] = `Bearer ${token}`;
    if (options.key !== null) headers['idempotency-key'] = options.key ?? randomUUID();
    const res = await importPost(
      new NextRequest(`${URL_BASE}${options.query ?? ''}`, { method: 'POST', headers, body: form }),
    );
    return { status: res.status, json: await res.json(), headers: res.headers };
  }

  const savedRows = async (): Promise<number> =>
    (await db.orm.public.Transaction.where({ remarks }).all()).length;

  beforeAll(async () => {
    const orm = db.orm.public;
    const role = await orm.Role.where({ name: 'Admin' }).first();
    if (!role) throw new Error('role Admin missing; run npm run seed');
    const user = await orm.User.create({
      name: `Importer ${tag}`,
      email: `importer-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'),
      roleId: role.id,
    });
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    ({ token } = await signAccessToken({
      userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion,
    }));
  });

  it('rejects an unauthenticated upload with 401', async () => {
    const result = await upload(await workbook([incomeRow()]), { auth: false });

    expect(result.status).toBe(401);
  });

  it('dry run validates a good file and saves nothing', async () => {
    const result = await upload(await workbook([incomeRow(), expenseRow()]), {
      query: '?dryRun=true', key: null,
    });

    expect(result.status).toBe(200);
    expect(result.json.data).toMatchObject({
      dryRun: true, totalRows: 2, validRows: 2, importedRows: 0, errorCount: 0,
      incomeRows: 1, expenseRows: 1,
    });
    expect(await savedRows()).toBe(0);
  });

  it('dry run reports every bad row with its worksheet row number', async () => {
    const result = await upload(
      await workbook([
        incomeRow(),
        incomeRow({ category: 'Nope' }),
        expenseRow({ amount: '-5' }),
      ]),
      { query: '?dryRun=true', key: null },
    );

    expect(result.status).toBe(200);
    expect(result.json.data.validRows).toBe(1);
    expect(result.json.data.errors.map((e: { row: number }) => e.row)).toEqual([3, 4]);
    expect(await savedRows()).toBe(0);
  });

  it('imports income and expense rows with server-computed totals', async () => {
    const result = await upload(await workbook([incomeRow(), expenseRow()]));

    expect(result.status).toBe(201);
    expect(result.json.data).toMatchObject({ importedRows: 2, errorCount: 0 });
    const rows = await db.orm.public.Transaction.where({ remarks }).all();
    const income = rows.find(row => row.type === 'income');
    const expense = rows.find(row => row.type === 'expense');
    expect(income?.total).toBe('145.00');
    expect(income?.referenceNo).toMatch(/^INC-/);
    expect(expense?.total).toBe('3200.00');
    expect(expense?.referenceNo).toMatch(/^EXP-/);
  });

  it('replays a retry of the same file and key without duplicating rows', async () => {
    const bytes = await workbook([expenseRow({ remarks: `${remarks}-retry` })]);
    const key = randomUUID();

    const first = await upload(bytes, { key });
    const second = await upload(bytes, { key });

    expect(first.status).toBe(201);
    expect(second.headers.get('idempotent-replayed')).toBe('true');
    const saved = await db.orm.public.Transaction.where({ remarks: `${remarks}-retry` }).all();
    expect(saved).toHaveLength(1);
  });

  it('saves nothing when any row fails, and answers 422 IMPORT_FAILED', async () => {
    const failing = `${remarks}-atomic`;
    const result = await upload(
      await workbook([expenseRow({ remarks: failing }), incomeRow({ remarks: failing, item: 'Nope' })]),
    );

    expect(result.status).toBe(422);
    expect(result.json.error.code).toBe('IMPORT_FAILED');
    expect(result.json.error.details[0]).toMatchObject({ row: 3, column: 'item' });
    expect(await db.orm.public.Transaction.where({ remarks: failing }).all()).toHaveLength(0);
  });

  describe('the same file uploaded twice', () => {
    const fileOf = async (tagSuffix: string): Promise<Uint8Array> =>
      workbook([expenseRow({ remarks: `${remarks}-${tagSuffix}`, amount: '77.00' })]);
    const savedWith = async (suffix: string): Promise<number> =>
      (await db.orm.public.Transaction.where({ remarks: `${remarks}-${suffix}` }).all()).length;

    it('imports once when two uploads with DIFFERENT keys arrive at the same time', async () => {
      const bytes = await fileOf('race');

      const results = await Promise.all([upload(bytes), upload(bytes)]);

      expect(results.map(result => result.status).sort()).toEqual([201, 409]);
      const refused = results.find(result => result.status === 409);
      expect(refused?.json.error.code).toBe('IMPORT_DUPLICATE');
      expect(await savedWith('race')).toBe(1);
    });

    it('imports once and replays when two uploads share the SAME key', async () => {
      const bytes = await fileOf('samekey');
      const key = randomUUID();

      const results = await Promise.all([upload(bytes, { key }), upload(bytes, { key })]);

      expect(results.map(result => result.status)).toEqual([201, 201]);
      expect(results.filter(result => result.headers.get('idempotent-replayed') === 'true')).toHaveLength(1);
      expect(await savedWith('samekey')).toBe(1);
    });

    it('refuses the same file chosen again later, even with a new key', async () => {
      const bytes = await fileOf('later');
      await upload(bytes);

      const again = await upload(bytes);

      expect(again.status).toBe(409);
      expect(again.json.error.code).toBe('IMPORT_DUPLICATE');
      expect(await savedWith('later')).toBe(1);
    });

    it('lets the same file in again after its transactions were deleted', async () => {
      const bytes = await fileOf('retry');
      expect((await upload(bytes)).status).toBe(201);
      await db.orm.public.Transaction.where({ remarks: `${remarks}-retry` }).deleteAll();

      const again = await upload(bytes);

      expect(again.status).toBe(201);
      expect(await savedWith('retry')).toBe(1);
    });

    it('warns on a dry run of a file that was already imported', async () => {
      const bytes = await fileOf('warn');
      await upload(bytes);

      const check = await upload(bytes, { query: '?dryRun=true', key: null });

      expect(check.status).toBe(409);
    });

    it('does not block fixing and re-uploading a file whose first attempt failed', async () => {
      const failing = await workbook([expenseRow({ remarks: `${remarks}-fix`, category: 'Nope' })]);
      expect((await upload(failing)).status).toBe(422);

      const again = await upload(failing);

      expect(again.status).toBe(422);
      expect(again.json.error.code).toBe('IMPORT_FAILED');
    });
  });

  it('requires an Idempotency-Key for a real import', async () => {
    const result = await upload(await workbook([expenseRow()]), { key: null });

    expect(result.status).toBe(400);
    expect(result.json.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('rejects a file that is not an .xlsx workbook', async () => {
    const result = await upload(new TextEncoder().encode('type,date\nincome,2026-01-01'), {
      name: 'sales.csv', query: '?dryRun=true', key: null,
    });

    expect(result.status).toBe(422);
    expect(result.json.error.code).toBe('IMPORT_FILE_INVALID');
  });

  it.each([
    ['expense', 'expense-import-template.xlsx'],
    ['income', 'income-import-template.xlsx'],
  ])('serves the %s template workbook', async (type, fileName) => {
    const res = await templateGet(
      new NextRequest(`${URL_BASE}/template?type=${type}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(XLSX_TYPE);
    expect(res.headers.get('content-disposition')).toContain(fileName);
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it('rejects a template request without a valid type', async () => {
    const res = await templateGet(
      new NextRequest(`${URL_BASE}/template`, { headers: { authorization: `Bearer ${token}` } }),
    );

    expect(res.status).toBe(400);
  });

  it('imports an expense-only sheet that has no type column', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Expenses');
    sheet.addRow(['Date', 'Category', 'Subcategory', 'Paid To', 'Amount', 'Payment Method', 'Remarks']);
    sheet.addRow(['2026-01-15', 'Supplies', null, 'Kerala Paper Traders', 2550, 'Cash', `${remarks}-sheet`]);
    const bytes = new Uint8Array(await book.xlsx.writeBuffer());

    const result = await upload(bytes);

    expect(result.status).toBe(201);
    const saved = await db.orm.public.Transaction.where({ remarks: `${remarks}-sheet` }).all();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ type: 'expense', total: '2550.00' });
  });

  describe('categories and subcategories that do not exist yet', () => {
    const categoryName = `Imp Cat ${tag}`;
    const rowFor = (over: TRow = {}): TRow =>
      expenseRow({ category: categoryName, subcategory: `Imp Sub ${tag}`, ...over });
    const categoryCount = async (): Promise<number> =>
      (await db.orm.public.Category.where({ name: categoryName }).all()).length;

    it('previews them on a dry run but creates nothing', async () => {
      const result = await upload(await workbook([rowFor({ remarks: `${remarks}-dry-cat` })]), {
        query: '?dryRun=true',
      });

      expect(result.status).toBe(200);
      expect(result.json.data.newCategories).toEqual([categoryName]);
      expect(result.json.data.newSubcategories).toEqual([`${categoryName} › Imp Sub ${tag}`]);
      expect(await categoryCount()).toBe(0);
    });

    it('creates nothing when the import fails', async () => {
      const bad = rowFor({ remarks: `${remarks}-bad-cat`, payment_method: 'Nope' });

      const result = await upload(await workbook([bad]));

      expect(result.status).toBe(422);
      expect(await categoryCount()).toBe(0);
    });

    it('creates the category and subcategory with the import', async () => {
      const result = await upload(await workbook([rowFor({ remarks: `${remarks}-new-cat` })]));

      expect(result.status).toBe(201);
      expect(result.json.data.newCategories).toEqual([categoryName]);
      const category = await db.orm.public.Category.where({ name: categoryName }).first();
      expect(category).toMatchObject({ status: 'active' });
      const subs = await db.orm.public.Subcategory.where({ categoryId: category!.id }).all();
      expect(subs.map(sub => sub.name)).toEqual([`Imp Sub ${tag}`]);
    });

    it('creates an unknown customer by name and links the transaction to it', async () => {
      const customerName = `Imp Customer ${tag}`;
      const row = incomeRow({ customer: customerName, remarks: `${remarks}-new-cust` });

      const result = await upload(await workbook([row]));

      expect(result.status).toBe(201);
      expect(result.json.data.newCustomers).toEqual([customerName]);
      const customers = await db.orm.public.Customer.where({ name: customerName }).all();
      expect(customers).toHaveLength(1);
      const saved = await db.orm.public.Transaction.where({ remarks: `${remarks}-new-cust` }).all();
      expect(saved[0]?.customerId).toBe(customers[0]?.id);
    });
  });
});
