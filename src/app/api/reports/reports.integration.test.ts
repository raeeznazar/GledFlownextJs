import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { and } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { FALLBACK_TIMEZONE } from '@/lib/common/constants';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { parseYmd, startOfZonedDay } from '@/lib/transactions/date-range';
import { db } from '@/prisma/db';

import { GET as breakdownGet } from '../analytics/breakdown/route';
import { GET as summaryGet } from '../analytics/summary/route';
import { GET as exportGet } from './[reportType]/export/route';
import { GET as reportGet } from './[reportType]/route';

import type { TTestJson } from '@/lib/common/test-json';

// Integration: real DB + real JWT sessions. Refuses to run unless the DB URL contains "_test".
const SUITE = selectIntegrationSuite('reports', process.env['DATABASE_URL'] ?? '', describe);

type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(handler: THandler, path: string, query: string, token?: string, params: Record<string, string> = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  const req = new NextRequest(`http://localhost/api/${path}${query}`, { method: 'GET', headers });
  return handler(req, { params: Promise.resolve(params) } as never);
}
const json = async (res: Response) => ({ status: res.status, json: (await res.json()) as TTestJson });

// 2018 keeps these fixtures away from the analytics suite (2019) and every other suite.
const RANGE = 'dateFrom=2018-06-01&dateTo=2018-06-30';
const EMPTY = 'dateFrom=2018-09-01&dateTo=2018-09-30';
const at = (ymd: string, hour = 12): Date =>
  new Date(startOfZonedDay(parseYmd(ymd), FALLBACK_TIMEZONE).getTime() + hour * 3600_000);
const WINDOW_FROM = at('2018-04-01', 0);
const WINDOW_TO = at('2018-10-01', 0);

SUITE('Reports (RPT-01, RPT-02)', () => {
  const tag = randomUUID().slice(0, 6);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let incCat = '';
  let paymentMethodId = '';

  async function makeUser(label: string, keys: string[]): Promise<void> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Rpt ${label} ${tag}`, description: 'test', experience: 'intelligence' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`, email: `rpt-${label}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'), roleId: role.id,
    });
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000),
    });
    tokens[label] = (await signAccessToken({ userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion })).token;
    ids[label] = user.id;
  }

  async function clearWindow(): Promise<void> {
    const orm = db.orm.public;
    const rows = await orm.Transaction.where(t => and(t.occurredAt.gte(WINDOW_FROM), t.occurredAt.lt(WINDOW_TO))).all();
    for (const row of rows.filter(r => r.type === 'refund')) await orm.Transaction.where({ id: row.id }).deleteAll();
    for (const row of rows.filter(r => r.type !== 'refund')) await orm.Transaction.where({ id: row.id }).deleteAll();
  }

  async function txn(over: Record<string, unknown>): Promise<{ id: string }> {
    return db.orm.public.Transaction.create({
      referenceNo: `RPT-${randomUUID().slice(0, 16)}`, status: 'completed', quantity: '1', discountAmount: '0.00',
      recordedById: ids['exporter'], paymentMethodId, ...over, unitPrice: over['total'], subtotal: over['total'],
    } as never);
  }

  beforeAll(async () => {
    const orm = db.orm.public;
    const full = ['analytics:view', 'transaction:view_all', 'expense:view_all'];
    await makeUser('viewer', [...full, 'report:view']);
    await makeUser('financialsOnly', ['analytics:view', 'transaction:view_all', 'report:view']);
    await makeUser('exporter', [...full, 'report:view', 'report:export']);
    await makeUser('analyticsOnly', ['analytics:view']);
    await clearWindow();
    paymentMethodId = (await orm.PaymentMethod.create({ name: `Rpt PM ${tag}`, code: `r${tag}`, sortOrder: 9000 } as never)).id;
    incCat = (await orm.Category.create({ name: `Printing ${tag}`, sortOrder: 1 })).id;
    const paper = (await orm.Category.create({ name: `Paper ${tag}`, sortOrder: 1 })).id;
    const rent = (await orm.Category.create({ name: `Rent ${tag}`, sortOrder: 2 })).id;
    const item = (await orm.Item.create({ name: `Alpha ${tag}`, itemType: 'service', categoryId: incCat, defaultPrice: '10.00' } as never)).id;

    const i1 = (await txn({ type: 'income', total: '100.00', occurredAt: at('2018-06-03', 10), categoryId: incCat, itemId: item })).id;
    await txn({ type: 'income', total: '50.00', occurredAt: at('2018-06-04', 10), categoryId: incCat, itemId: item });
    await txn({ type: 'income', total: '200.00', occurredAt: at('2018-06-10', 11), categoryId: incCat });
    await txn({ type: 'income', total: '999.00', occurredAt: at('2018-06-05', 9), categoryId: incCat, status: 'cancelled', cancelledAt: new Date(), cancelledById: ids['exporter'], cancelledReason: 'test' });
    await txn({ type: 'refund', total: '20.00', occurredAt: at('2018-06-08', 9), originalTransactionId: i1, refundReason: 'test' });
    await txn({ type: 'refund', total: '5.00', occurredAt: at('2018-06-09', 9), originalTransactionId: i1, refundReason: 'test', status: 'cancelled', cancelledAt: new Date(), cancelledById: ids['exporter'], cancelledReason: 'test' });
    await txn({ type: 'expense', total: '60.00', occurredAt: at('2018-06-02', 9), categoryId: paper, payeeName: 'Vendor' });
    await txn({ type: 'expense', total: '90.00', occurredAt: at('2018-06-05', 9), categoryId: rent, payeeName: 'Landlord' });
    // May income refunded in June: the refund counts in June (its own date), attributed to the original category.
    const m1 = (await txn({ type: 'income', total: '80.00', occurredAt: at('2018-05-10', 10), categoryId: incCat, itemId: item })).id;
    await txn({ type: 'refund', total: '10.00', occurredAt: at('2018-06-15', 9), originalTransactionId: m1, refundReason: 'test' });
  });

  afterAll(async () => {
    await clearWindow();
    await db.orm.public.PaymentMethod.where({ id: paymentMethodId }).deleteAll();
  });

  describe('security and validation', () => {
    it('401 without or with a bad token; 403 without report:view', async () => {
      expect((await call(reportGet as THandler, 'reports/revenue', `?${RANGE}`, undefined, { reportType: 'revenue' })).status).toBe(401);
      expect((await call(reportGet as THandler, 'reports/revenue', `?${RANGE}`, 'nope', { reportType: 'revenue' })).status).toBe(401);
      const denied = await json(await call(reportGet as THandler, 'reports/revenue', `?${RANGE}`, tokens['analyticsOnly'], { reportType: 'revenue' }));
      expect([denied.status, denied.json.error.code]).toEqual([403, 'PERMISSION_DENIED']);
    });
    it('403 for report:view without the all-scope financial permissions (expense needs expense:view_all)', async () => {
      const revenue = await json(await call(reportGet as THandler, 'reports/revenue', `?${RANGE}`, tokens['financialsOnly'], { reportType: 'revenue' }));
      expect(revenue.status).toBe(200);
      const expense = await json(await call(reportGet as THandler, 'reports/expense', `?${RANGE}`, tokens['financialsOnly'], { reportType: 'expense' }));
      expect([expense.status, expense.json.error.code]).toEqual([403, 'PERMISSION_DENIED']);
    });
    it('export needs report:export (report:view is not enough)', async () => {
      const q = `?${RANGE}&format=csv`;
      expect((await call(exportGet as THandler, 'reports/revenue/export', q, tokens['viewer'], { reportType: 'revenue' })).status).toBe(403);
      expect((await call(exportGet as THandler, 'reports/revenue/export', q, undefined, { reportType: 'revenue' })).status).toBe(401);
    });
    it('404 REPORT_TYPE_NOT_FOUND for an unknown type', async () => {
      const res = await json(await call(reportGet as THandler, 'reports/custom', `?${RANGE}`, tokens['viewer'], { reportType: 'custom' }));
      expect([res.status, res.json.error.code]).toEqual([404, 'REPORT_TYPE_NOT_FOUND']);
    });
    it.each([
      ['missing range', ''],
      ['preset together with dates', `?datePreset=today&${RANGE}`],
      ['dateFrom after dateTo', '?dateFrom=2018-07-01&dateTo=2018-06-01'],
      ['bad granularity', `?${RANGE}&granularity=hour`],
    ])('400 for %s', async (_n, query) => {
      expect((await call(reportGet as THandler, 'reports/revenue', query, tokens['viewer'], { reportType: 'revenue' })).status).toBe(400);
    });
    it('422 DATE_RANGE_TOO_LARGE beyond three years', async () => {
      const res = await json(await call(reportGet as THandler, 'reports/revenue', '?dateFrom=2010-01-01&dateTo=2018-06-30', tokens['viewer'], { reportType: 'revenue' }));
      expect([res.status, res.json.error.code]).toEqual([422, 'DATE_RANGE_TOO_LARGE']);
    });
    it('400 for an invalid export format', async () => {
      expect((await call(exportGet as THandler, 'reports/revenue/export', `?${RANGE}&format=docx`, tokens['exporter'], { reportType: 'revenue' })).status).toBe(400);
    });
  });

  describe('RPT-01 revenue', () => {
    const get = (query: string, type = 'revenue') =>
      call(reportGet as THandler, `reports/${type}`, `?${query}`, tokens['viewer'], { reportType: type }).then(json);

    it('uses the analytics definitions: cancelled excluded, refunds on their own date, attributed to the original', async () => {
      const { status, json: body } = await get(`${RANGE}&compare=previous_period`);
      expect(status).toBe(200);
      const d = body.data;
      expect(d).toMatchObject({ reportType: 'revenue', title: 'Revenue Report', granularity: 'day' });
      expect(d.summary.grossRevenue).toMatchObject({ value: '350.00', previous: '80.00' });
      expect(d.summary.refunds.value).toBe('30.00');
      expect(d.summary.netRevenue.value).toBe('320.00');
      expect(d.compareRange).toMatchObject({ mode: 'previous_period' });
      const refunds = d.sections.find((s: TTestJson) => s.key === 'refunds');
      expect(refunds.rows).toEqual([[`Printing ${tag}`, '30.00', 2, 100]]);
      expect(JSON.stringify(body)).not.toMatch(/"id":"[0-9a-f-]{36}".*referenceNo/);
    });
    it('agrees with ANL-01 and ANL-03 for identical filters', async () => {
      const report = (await get(RANGE)).json.data;
      const summary = await json(await call(summaryGet as THandler, 'analytics/summary', `?${RANGE}`, tokens['viewer']));
      for (const key of ['grossRevenue', 'refunds', 'netRevenue']) {
        expect(report.summary[key]).toEqual(summary.json.data.metrics[key]);
      }
      const breakdown = await json(await call(breakdownGet as THandler, 'analytics/breakdown', `?${RANGE}&type=income&dimension=category&limit=100`, tokens['viewer']));
      const byCategory = report.sections.find((s: TTestJson) => s.key === 'byCategory');
      const mine = breakdown.json.data.rows.find((r: TTestJson) => r.label === `Printing ${tag}`);
      expect(byCategory.rows.find((r: TTestJson[]) => r[0] === `Printing ${tag}`)?.[1]).toBe(mine.value);
    });
    it('compare=none omits the comparison range', async () => {
      const d = (await get(`${RANGE}&compare=none`)).json.data;
      expect(d.compareRange).toBeNull();
    });
    it('previous_year compares with the same dates one year earlier', async () => {
      const d = (await get(`${RANGE}&compare=previous_year`)).json.data;
      expect(d.compareRange).toMatchObject({ from: '2017-06-01', to: '2017-06-30', mode: 'previous_year' });
    });
    it('an empty period returns zeros and a null margin (profitability)', async () => {
      const d = (await get(`${EMPTY}&compare=none`, 'profitability')).json.data;
      expect(d.summary.netRevenue.value).toBe('0.00');
      expect(d.summary.margin.value).toBeNull();
      const trend = d.sections.find((s: TTestJson) => s.key === 'marginTrend');
      expect(trend.rows.every((r: TTestJson[]) => r[3] === null)).toBe(true);
    });
  });

  describe('RPT-01 expense and profitability', () => {
    const get = (type: string) =>
      call(reportGet as THandler, `reports/${type}`, `?${RANGE}`, tokens['viewer'], { reportType: type }).then(json);

    it('expense report: totals, largest expense and sections', async () => {
      const d = (await get('expense')).json.data;
      expect(d.summary.expenses.value).toBe('150.00');
      expect(d.summary.largestExpense).toMatchObject({ amount: '90.00', category: `Rent ${tag}`, occurredOn: '2018-06-05' });
      expect(d.sections.map((s: TTestJson) => s.key)).toEqual(['byCategory', 'bySubcategory', 'series', 'largestExpenses']);
      expect(d.sections[3].rows[0]).toEqual(['2018-06-05', `Rent ${tag}`, null, 'Landlord', '90.00']);
    });
    it('profitability report: waterfall reconciles; item profit is marked unavailable without D-15', async () => {
      const d = (await get('profitability')).json.data;
      expect(d.summary.profit.value).toBe('170.00');
      const waterfall = d.sections.find((s: TTestJson) => s.key === 'waterfall').rows;
      expect(waterfall.map((r: TTestJson[]) => r[1])).toEqual(['350.00', '-30.00', '320.00', '-150.00', '170.00']);
      if (process.env['ANALYTICS_COST_ENABLED'] !== 'true') {
        const items = d.sections.find((s: TTestJson) => s.key === 'itemProfitability');
        expect(items.unavailable.code).toBe('COST_DATA_UNAVAILABLE');
        expect(items.rows).toEqual([]);
      }
    });
  });

  describe('RPT-02 export', () => {
    const download = (type: string, format: string) =>
      call(exportGet as THandler, `reports/${type}/export`, `?${RANGE}&format=${format}`, tokens['exporter'], { reportType: type });

    it('csv: headers, figures equal RPT-01, and an audit row is written', async () => {
      const before = (await db.orm.public.AuditLog.where({ action: 'report.exported', userId: ids['exporter'] }).all()).length;
      const res = await download('revenue', 'csv');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/csv');
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="gledflow-revenue-report.csv"');
      const text = await res.text();
      expect(text).toContain('Revenue by category');
      expect(text).toContain('Gross revenue,350.00,80.00');
      expect(text).toContain('Net revenue,320.00');
      const after = await db.orm.public.AuditLog.where({ action: 'report.exported', userId: ids['exporter'] }).all();
      expect(after.length).toBe(before + 1);
    });
    it('xlsx and pdf: correct type, extension and file signature', async () => {
      const xlsx = await download('expense', 'xlsx');
      expect(xlsx.headers.get('content-type')).toContain('spreadsheetml.sheet');
      expect(xlsx.headers.get('content-disposition')).toContain('gledflow-expense-report.xlsx');
      expect(Buffer.from(await xlsx.arrayBuffer()).subarray(0, 2).toString()).toBe('PK');
      const pdf = await download('profitability', 'pdf');
      expect(pdf.headers.get('content-type')).toBe('application/pdf');
      expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    });
    it('unknown report type is 404 on export too', async () => {
      expect((await call(exportGet as THandler, 'reports/x/export', `?${RANGE}&format=csv`, tokens['exporter'], { reportType: 'x' })).status).toBe(404);
    });
  });
});
