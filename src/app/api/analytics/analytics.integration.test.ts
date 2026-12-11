import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { and } from '@prisma/orm-postgres/orm-client';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getInsights, getItemDetail } from '@/lib/analytics/analytics.service';
import { findFirstActivityDate } from '@/lib/analytics/repository';
import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { FALLBACK_TIMEZONE } from '@/lib/common/constants';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { parseYmd, startOfZonedDay } from '@/lib/transactions/date-range';
import { toDecimal } from '@/lib/transactions/money';
import { db } from '@/prisma/db';

import { GET as breakdownGet } from './breakdown/route';
import { GET as insightsGet } from './insights/route';
import { GET as itemDetailGet } from './items/[itemId]/route';
import { GET as itemsGet } from './items/route';
import { GET as summaryGet } from './summary/route';
import { GET as trendsGet } from './trends/route';

import type { TTestJson } from '@/lib/common/test-json';

// Integration: real DB + real JWT sessions. Refuses to run unless the DB URL contains "_test".
const SUITE = selectIntegrationSuite('analytics', process.env['DATABASE_URL'] ?? '', describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(handler: THandler, query: string, token?: string, params: Record<string, string> = {}): Promise<IResult> {
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  const req = new NextRequest(`http://localhost/api/analytics${query}`, { method: 'GET', headers });
  const res = await handler(req, { params: Promise.resolve(params) } as never);
  return { status: res.status, json: await res.json() };
}

// 2019 keeps these fixtures away from every other suite's "now" and 2020 data.
const RANGE = 'dateFrom=2019-06-01&dateTo=2019-06-30';
const EMPTY_RANGE = 'dateFrom=2019-07-01&dateTo=2019-07-31';
const at = (ymd: string, hour = 12): Date =>
  new Date(startOfZonedDay(parseYmd(ymd), FALLBACK_TIMEZONE).getTime() + hour * 3600_000);
const WINDOW_FROM = at('2019-04-01', 0);
const WINDOW_TO = at('2019-08-01', 0);

SUITE('Analytics (ANL-01..ANL-06)', () => {
  const tag = randomUUID().slice(0, 6);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const created = { items: [] as string[] };

  async function makeUser(label: string, keys: string[]): Promise<void> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Anl ${label} ${tag}`, description: 'test', experience: 'intelligence' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`, email: `anl-${label}-${tag}@example.test`,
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
      referenceNo: `ANL-${randomUUID().slice(0, 16)}`, status: 'completed', quantity: '1', discountAmount: '0.00',
      recordedById: ids['admin'], ...over, unitPrice: over['total'], subtotal: over['total'],
    } as never);
  }

  let cash = ''; let upi = ''; let incCat = ''; let sub = ''; let paperCat = ''; let rentCat = '';
  let itemA = ''; let itemB = ''; let c1 = ''; let i1 = '';

  beforeAll(async () => {
    const orm = db.orm.public;
    await makeUser('admin', ['analytics:view']);
    await makeUser('dashOnly', ['dashboard:view', 'transaction:view_all']);
    await clearWindow();
    cash = (await orm.PaymentMethod.create({ name: `Cash ${tag}`, code: `cash_${tag}` })).id;
    upi = (await orm.PaymentMethod.create({ name: `UPI ${tag}`, code: `upi_${tag}` })).id;
    incCat = (await orm.Category.create({ name: `Printing ${tag}`, kind: 'income', sortOrder: 1 })).id;
    paperCat = (await orm.Category.create({ name: `Paper ${tag}`, kind: 'expense', sortOrder: 1 })).id;
    rentCat = (await orm.Category.create({ name: `Rent ${tag}`, kind: 'expense', sortOrder: 2 })).id;
    sub = (await orm.Subcategory.create({ categoryId: incCat, name: `Color ${tag}`, sortOrder: 1 })).id;
    itemA = (await orm.Item.create({ name: `Alpha ${tag}`, itemType: 'service', categoryId: incCat, defaultPrice: '10.00', standardCost: '4.00' } as never)).id;
    itemB = (await orm.Item.create({ name: `Beta ${tag}`, itemType: 'product', categoryId: incCat, defaultPrice: '100.00', status: 'inactive' } as never)).id;
    created.items.push(itemA, itemB);
    c1 = (await orm.Customer.create({ name: `Customer ${tag}` } as never)).id;

    // --- current window: June 2019 (Mon 3rd .. Wed 12th) ---
    i1 = (await txn({ type: 'income', total: '100.00', quantity: '10', unitCost: '4.00', occurredAt: at('2019-06-03', 10), categoryId: incCat, subcategoryId: sub, itemId: itemA, customerId: c1, paymentMethodId: cash })).id;
    await txn({ type: 'income', total: '50.00', quantity: '5', unitCost: '4.00', occurredAt: at('2019-06-04', 20.5), categoryId: incCat, itemId: itemA, customerId: c1, paymentMethodId: upi });
    await txn({ type: 'income', total: '200.00', quantity: '2', occurredAt: at('2019-06-10', 11), categoryId: incCat, itemId: itemB, paymentMethodId: cash });
    await txn({ type: 'income', total: '30.00', occurredAt: at('2019-06-12', 12), paymentMethodId: cash });
    // cancelled sale: must never count
    await txn({ type: 'income', total: '999.00', occurredAt: at('2019-06-05', 9), categoryId: incCat, itemId: itemA, paymentMethodId: cash, status: 'cancelled', cancelledAt: new Date(), cancelledById: ids['admin'], cancelledReason: 'test' });
    // refund of I1 recorded WITHOUT category/item: attribution must come from the original
    await txn({ type: 'refund', total: '20.00', occurredAt: at('2019-06-08', 9), originalTransactionId: i1, refundReason: 'test', paymentMethodId: upi, customerId: c1 });
    await txn({ type: 'refund', total: '5.00', occurredAt: at('2019-06-09', 9), originalTransactionId: i1, refundReason: 'test', paymentMethodId: upi, status: 'cancelled', cancelledAt: new Date(), cancelledById: ids['admin'], cancelledReason: 'test' });
    await txn({ type: 'expense', total: '60.00', occurredAt: at('2019-06-02', 9), categoryId: paperCat, payeeName: 'Vendor', paymentMethodId: cash });
    await txn({ type: 'expense', total: '90.00', occurredAt: at('2019-06-05', 9), categoryId: rentCat, payeeName: 'Landlord', paymentMethodId: cash });
    // --- previous period: 2019-05-02 .. 2019-05-31 ---
    await txn({ type: 'income', total: '80.00', quantity: '8', unitCost: '4.00', occurredAt: at('2019-05-10', 10), categoryId: incCat, itemId: itemA, paymentMethodId: cash });
    await txn({ type: 'expense', total: '30.00', occurredAt: at('2019-05-12', 10), categoryId: paperCat, payeeName: 'Vendor', paymentMethodId: cash });
  });

  afterAll(async () => {
    delete process.env['ANALYTICS_COST_ENABLED'];
    await clearWindow();
  });

  describe('security', () => {
    const endpoints: Array<[string, THandler, string]> = [
      ['summary', summaryGet as THandler, ''], ['trends', trendsGet as THandler, ''],
      ['breakdown', breakdownGet as THandler, '?type=expense&dimension=category'],
      ['items', itemsGet as THandler, ''], ['insights', insightsGet as THandler, ''],
    ];
    for (const [name, handler, query] of endpoints) {
      it(`${name}: 401 without a token, 401 with a bad token, 403 without analytics:view`, async () => {
        expect((await call(handler, query)).status).toBe(401);
        expect((await call(handler, query, 'not-a-jwt')).status).toBe(401);
        const denied = await call(handler, query, tokens['dashOnly']);
        expect([denied.status, denied.json.error.code]).toEqual([403, 'PERMISSION_DENIED']);
      });
    }
    it('item detail is protected too', async () => {
      expect((await call(itemDetailGet as THandler, '', undefined, { itemId: itemA })).status).toBe(401);
      expect((await call(itemDetailGet as THandler, '', tokens['dashOnly'], { itemId: itemA })).status).toBe(403);
    });
    it('401 AUTH_TOKEN_EXPIRED for an expired token', async () => {
      const session = await db.orm.public.Session.create({ userId: ids['admin'] as string, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) });
      const expired = await new SignJWT({ sid: session.id, pv: 0 }).setProtectedHeader({ alg: 'HS256' }).setSubject(ids['admin'] as string)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 7200).setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
        .sign(new TextEncoder().encode(process.env['JWT_SECRET']));
      const res = await call(summaryGet as THandler, `?${RANGE}`, expired);
      expect([res.status, res.json.error.code]).toEqual([401, 'AUTH_TOKEN_EXPIRED']);
    });
  });

  describe('ANL-01 summary', () => {
    const get = (query: string) => call(summaryGet as THandler, `?${query}`, tokens['admin']);

    it('computes the shared definitions and compares with the previous period', async () => {
      const { status, json } = await get(`${RANGE}&compare=previous_period`);
      expect(status).toBe(200);
      const d = json.data;
      expect(d.range).toEqual({ from: '2019-06-01', to: '2019-06-30', label: 'Custom range' });
      expect(d.compareRange).toEqual({ from: '2019-05-02', to: '2019-05-31', mode: 'previous_period' });
      expect(d.metrics.grossRevenue).toEqual({ value: '380.00', previous: '80.00', changePct: 375, direction: 'up' });
      expect(d.metrics.refunds).toMatchObject({ value: '20.00', previous: '0.00', changePct: null });
      expect(d.metrics.netRevenue.value).toBe('360.00');
      expect(d.metrics.expenses).toMatchObject({ value: '150.00', previous: '30.00', changePct: 400 });
      expect(d.metrics.profit).toMatchObject({ value: '210.00', previous: '50.00' });
      expect(d.metrics.margin).toMatchObject({ value: 58.3, previous: 62.5 });
      expect(d.metrics.incomeCount).toMatchObject({ value: 4, previous: 1 });
      expect(d.metrics.averageDailyExpense).toMatchObject({ value: '5.00', previous: '1.00' });
    });

    it('waterfall reconciles and largestExpense carries no transaction id', async () => {
      const { json } = await get(`${RANGE}&compare=none`);
      expect(json.data.waterfall).toEqual([
        { step: 'grossRevenue', value: '380.00' }, { step: 'refunds', value: '-20.00' },
        { step: 'netRevenue', value: '360.00' }, { step: 'expenses', value: '-150.00' }, { step: 'profit', value: '210.00' },
      ]);
      expect(json.data.largestExpense).toEqual({ amount: '90.00', category: { id: rentCat, name: `Rent ${tag}` }, occurredOn: '2019-06-05' });
    });

    it('compare=none omits comparison; previous_year compares with the same dates a year earlier', async () => {
      const none = (await get(`${RANGE}&compare=none`)).json.data;
      expect(none.compareRange).toBeNull();
      expect(none.metrics.grossRevenue).toMatchObject({ previous: null, changePct: null, direction: null });
      const year = (await get(`${RANGE}&compare=previous_year`)).json.data;
      expect(year.compareRange).toEqual({ from: '2018-06-01', to: '2018-06-30', mode: 'previous_year' });
      expect(year.metrics.grossRevenue).toMatchObject({ previous: '0.00', changePct: null });
    });

    it('returns only the requested metrics', async () => {
      const { json } = await get(`${RANGE}&metrics=grossRevenue,expenses`);
      expect(Object.keys(json.data.metrics)).toEqual(['grossRevenue', 'expenses']);
      expect(json.data.waterfall).toBeUndefined();
    });

    it('margin is null when net revenue is zero', async () => {
      const { json } = await get(`${EMPTY_RANGE}&compare=none`);
      expect(json.data.metrics.margin.value).toBeNull();
      expect(json.data.metrics.netRevenue.value).toBe('0.00');
      expect(json.data.largestExpense).toBeNull();
    });

    it('matches an independent sum over the transaction rows', async () => {
      const rows = await db.orm.public.Transaction.where(t => and(t.occurredAt.gte(at('2019-06-01', 0)), t.occurredAt.lt(at('2019-07-01', 0)))).all();
      const live = rows.filter(r => r.status !== 'cancelled');
      const sum = (type: string) => live.filter(r => r.type === type).reduce((acc, r) => acc.plus(toDecimal(String(r.total))), toDecimal('0'));
      const { json } = await get(`${RANGE}&compare=none`);
      expect(json.data.metrics.grossRevenue.value).toBe(sum('income').toFixed(2));
      expect(json.data.metrics.refunds.value).toBe(sum('refund').toFixed(2));
      expect(json.data.metrics.expenses.value).toBe(sum('expense').toFixed(2));
    });

    it('422 for invalid input', async () => {
      for (const bad of ['datePreset=today&dateFrom=2019-06-01&dateTo=2019-06-02', 'dateFrom=2019-06-30&dateTo=2019-06-01', 'compare=weekly', 'metrics=bogus', 'datePreset=forever', 'dateFrom=2019-02-30&dateTo=2019-03-01', 'dateFrom=2099-01-01&dateTo=2099-01-02']) {
        const res = await get(bad);
        expect([res.status, res.json.error.code], bad).toEqual([422, 'VALIDATION_FAILED']);
      }
    });
  });

  describe('ANL-02 trends', () => {
    const get = (query: string) => call(trendsGet as THandler, `?${query}`, tokens['admin']);

    it('daily buckets are zero-filled and respect the metric subset', async () => {
      const { json } = await get(`${RANGE}&metrics=grossRevenue,expenses&granularity=day&compare=previous_period`);
      const { buckets, compareBuckets } = json.data;
      expect(buckets).toHaveLength(30);
      expect(buckets[0]).toEqual({ start: '2019-06-01', label: '1 Jun', grossRevenue: '0.00', expenses: '0.00' });
      expect(buckets.find((b: { start: string }) => b.start === '2019-06-03')).toMatchObject({ grossRevenue: '100.00' });
      expect(buckets.find((b: { start: string }) => b.start === '2019-06-05')).toMatchObject({ expenses: '90.00' });
      expect(compareBuckets).toHaveLength(30);
      expect(compareBuckets.find((b: { start: string }) => b.start === '2019-05-10')).toMatchObject({ grossRevenue: '80.00' });
    });

    it('weekly buckets start on Monday', async () => {
      const { json } = await get(`${RANGE}&metrics=grossRevenue&granularity=week&compare=none`);
      expect(json.data.buckets.map((b: { start: string }) => b.start)).toEqual(['2019-05-27', '2019-06-03', '2019-06-10', '2019-06-17', '2019-06-24']);
      expect(json.data.buckets[1].grossRevenue).toBe('150.00');
      expect(json.data.buckets[2].grossRevenue).toBe('230.00');
      expect(json.data.compareBuckets).toBeUndefined();
    });

    it('monthly and yearly buckets; refunds are dated by their own date; profit = net - expenses', async () => {
      const month = (await get(`${RANGE}&granularity=month&compare=none`)).json.data.buckets;
      expect(month).toEqual([{ start: '2019-06-01', label: 'Jun 2019', grossRevenue: '380.00', netRevenue: '360.00', refunds: '20.00', expenses: '150.00', profit: '210.00' }]);
      const year = (await get(`${RANGE}&granularity=year&compare=none&metrics=netRevenue`)).json.data.buckets;
      expect(year).toEqual([{ start: '2019-01-01', label: '2019', netRevenue: '360.00' }]);
    });

    it('422 TOO_MANY_BUCKETS above 400 and 422 for a bad granularity', async () => {
      const many = await get('dateFrom=2018-01-01&dateTo=2019-06-30&granularity=day');
      expect([many.status, many.json.error.code]).toEqual([422, 'TOO_MANY_BUCKETS']);
      const ok = await get('dateFrom=2018-01-01&dateTo=2019-06-30&granularity=month&compare=none');
      expect(ok.status).toBe(200);
      const bad = await get(`${RANGE}&granularity=hour`);
      expect([bad.status, bad.json.error.code]).toEqual([422, 'VALIDATION_FAILED']);
    });
  });

  describe('ANL-03 breakdown', () => {
    const get = (query: string) => call(breakdownGet as THandler, `?${RANGE}&${query}`, tokens['admin']);

    it('expense by category with previous, share and changePct', async () => {
      const { json } = await get('type=expense&dimension=category');
      expect(json.data.total).toBe('150.00');
      expect(json.data.rows).toEqual([
        { key: rentCat, label: `Rent ${tag}`, value: '90.00', count: 1, sharePct: 60, previous: '0.00', changePct: null },
        { key: paperCat, label: `Paper ${tag}`, value: '60.00', count: 1, sharePct: 40, previous: '30.00', changePct: 100 },
      ]);
      expect(json.data.otherValue).toBe('0.00');
    });

    it('limit returns the top rows and otherValue holds the rest', async () => {
      const { json } = await get('type=expense&dimension=category&limit=1');
      expect(json.data.rows).toHaveLength(1);
      expect(json.data.rows[0].label).toBe(`Rent ${tag}`);
      expect(json.data.otherValue).toBe('60.00');
      expect(json.data.total).toBe('150.00');
    });

    it('refunds are attributed to the ORIGINAL transaction category and cancelled refunds are excluded', async () => {
      const { json } = await get('type=refund&dimension=category');
      expect(json.data.rows).toHaveLength(1);
      expect(json.data.rows[0]).toMatchObject({ key: incCat, value: '20.00', count: 1 });
    });

    it('income by category excludes cancelled sales', async () => {
      const { json } = await get('type=income&dimension=category');
      const row = json.data.rows.find((r: { key: string | null }) => r.key === incCat);
      expect(row).toMatchObject({ value: '350.00', count: 3 });
      expect(json.data.total).toBe('380.00');
    });

    it('subcategory needs a valid category of the right kind', async () => {
      const ok = await get(`type=income&dimension=subcategory&categoryId=${incCat}`);
      expect(ok.status).toBe(200);
      expect(ok.json.data.rows.map((r: { label: string; value: string }) => [r.label, r.value])).toEqual([
        ['No subcategory', '250.00'], [`Color ${tag}`, '100.00'],
      ]);
      for (const query of [
        'type=expense&dimension=subcategory', `type=income&dimension=subcategory&categoryId=${randomUUID()}`,
        `type=expense&dimension=subcategory&categoryId=${incCat}`, `type=income&dimension=category&categoryId=${incCat}`,
        'type=income&dimension=recordedBy',
      ]) {
        const res = await get(query);
        expect([res.status, res.json.error.code], query).toEqual([422, 'VALIDATION_FAILED']);
      }
    });

    it('payment method breakdown', async () => {
      const { json } = await get('type=income&dimension=paymentMethod');
      const byLabel = Object.fromEntries(json.data.rows.map((r: { label: string; value: string }) => [r.label, r.value]));
      expect(byLabel[`Cash ${tag}`]).toBe('330.00');
      expect(byLabel[`UPI ${tag}`]).toBe('50.00');
    });

    it('weekday, hour and month axes are complete and in natural order', async () => {
      const dow = (await get('type=income&dimension=dayOfWeek')).json.data;
      expect(dow.rows.map((r: { label: string }) => r.label)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
      expect(dow.rows.map((r: { value: string }) => r.value)).toEqual(['300.00', '50.00', '30.00', '0.00', '0.00', '0.00', '0.00']);
      const hour = (await get('type=income&dimension=hourOfDay')).json.data;
      expect(hour.rows).toHaveLength(24);
      expect(hour.rows[10]).toMatchObject({ key: '10', label: '10:00', value: '100.00', count: 1 });
      expect(hour.rows[20]).toMatchObject({ value: '50.00' });
      const month = (await get('type=income&dimension=month')).json.data;
      expect(month.rows).toEqual([{ key: '2019-06', label: 'Jun 2019', value: '380.00', count: 4, sharePct: 100, previous: null, changePct: null }]);
    });
  });

  describe('ANL-04 items', () => {
    const get = (query: string) => call(itemsGet as THandler, `?${RANGE}&${query}`, tokens['admin']);
    const names = (json: { data: Array<{ item: { name: string } }> }) => json.data.map(r => r.item.name);

    it('ranks by revenue, attributes refunds to the original item and reconciles with ANL-01', async () => {
      delete process.env['ANALYTICS_COST_ENABLED'];
      const { json } = await get('rankBy=revenue&compare=previous_period');
      expect(names(json)).toEqual([`Beta ${tag}`, `Alpha ${tag}`, 'Unassigned']);
      const alpha = json.data[1];
      expect(alpha).toMatchObject({ quantity: '15', netRevenue: '130.00', growthPct: 62.5, revenueSharePct: 36.1 });
      expect(json.data[2].item.id).toBeNull();
      const total = json.data.reduce((acc: ReturnType<typeof toDecimal>, r: { netRevenue: string }) => acc.plus(toDecimal(r.netRevenue)), toDecimal('0'));
      expect(total.toFixed(2)).toBe('360.00');
      expect(json.meta).toMatchObject({ page: 1, limit: 10, total: 3, totalPages: 1, costAvailable: false });
    });

    it('without D-15 cost/profit/margin are null and profit/margin rankings are refused', async () => {
      delete process.env['ANALYTICS_COST_ENABLED'];
      const { json } = await get('rankBy=revenue');
      expect(json.data.every((r: { cost: null; profit: null; marginPct: null }) => r.cost === null && r.profit === null && r.marginPct === null)).toBe(true);
      for (const rankBy of ['profit', 'margin']) {
        const res = await get(`rankBy=${rankBy}`);
        expect([res.status, res.json.error.code]).toEqual([422, 'COST_DATA_UNAVAILABLE']);
      }
    });

    it('with cost enabled it uses snapshotted unit costs and never invents missing ones', async () => {
      process.env['ANALYTICS_COST_ENABLED'] = 'true';
      try {
        const profit = await get('rankBy=profit&compare=previous_period');
        expect(profit.json.meta.costAvailable).toBe(true);
        expect(names(profit.json)[0]).toBe(`Alpha ${tag}`);
        expect(profit.json.data[0]).toMatchObject({ cost: '60.00', profit: '70.00', marginPct: 53.8 });
        // Beta has no unit_cost snapshot and Unassigned has no item: null, ranked last.
        expect(profit.json.data[1]).toMatchObject({ cost: null, profit: null, marginPct: null });
        expect((await get('rankBy=margin')).json.data[0].item.name).toBe(`Alpha ${tag}`);
      } finally {
        delete process.env['ANALYTICS_COST_ENABLED'];
      }
    });

    it('rank by quantity, growth, and ascending order', async () => {
      expect(names((await get('rankBy=quantity')).json)[0]).toBe(`Alpha ${tag}`);
      expect(names((await get('rankBy=growth&compare=previous_period')).json)[0]).toBe(`Alpha ${tag}`);
      expect(names((await get('rankBy=revenue&sortOrder=asc')).json)[0]).toBe('Unassigned');
      const noCompare = await get('rankBy=growth&compare=none');
      expect([noCompare.status, noCompare.json.error.code]).toEqual([422, 'VALIDATION_FAILED']);
    });

    it('filters by item type and category (the Unassigned row drops out) and includes inactive items', async () => {
      expect(names((await get('itemType=product')).json)).toEqual([`Beta ${tag}`]);
      expect(names((await get(`categoryId=${incCat}`)).json).sort()).toEqual([`Alpha ${tag}`, `Beta ${tag}`]);
    });

    it('paginates with page/limit', async () => {
      const { json } = await get('limit=1&page=2');
      expect(json.data).toHaveLength(1);
      expect(json.meta).toMatchObject({ page: 2, limit: 1, total: 3, totalPages: 3, hasNextPage: true });
      for (const bad of ['limit=0', 'limit=101', 'page=0', 'rankBy=cost', 'sortOrder=up']) {
        expect((await get(bad)).status, bad).toBe(422);
      }
    });
  });

  describe('ANL-05 item detail', () => {
    const detail = (itemId: string, query = `${RANGE}&compare=previous_period`) =>
      call(itemDetailGet as THandler, `/${itemId}?${query}`, tokens['admin'], { itemId });

    it('returns metrics with comparison, trend, weekday split and top customers', async () => {
      const { status, json } = await detail(itemA);
      expect(status).toBe(200);
      const d = json.data;
      expect(d.item).toMatchObject({ id: itemA, name: `Alpha ${tag}`, itemType: 'service' });
      expect(d.metrics.netRevenue).toEqual({ value: '130.00', previous: '80.00', changePct: 62.5, direction: 'up' });
      expect(d.metrics.quantity).toMatchObject({ value: '15', previous: '8' });
      expect(d.metrics.profit.value).toBeNull();
      expect(d.trend.granularity).toBe('day');
      expect(d.trend.buckets).toHaveLength(30);
      expect(d.trend.buckets.find((b: { start: string }) => b.start === '2019-06-08').netRevenue).toBe('-20.00');
      expect(d.byDayOfWeek.map((r: { netRevenue: string }) => r.netRevenue)).toEqual(['100.00', '50.00', '0.00', '0.00', '0.00', '-20.00', '0.00']);
      expect(d.byMonth).toHaveLength(12);
      expect(d.topCustomers).toEqual([{ customer: { id: c1, name: `Customer ${tag}` }, netRevenue: '130.00', transactionCount: 2 }]);
      expect(d.insight).toBe(`Alpha ${tag} revenue grew 63% compared with the previous period.`);
    });

    it('computes profit and margin when cost is enabled', async () => {
      process.env['ANALYTICS_COST_ENABLED'] = 'true';
      try {
        const { json } = await detail(itemA);
        expect(json.data.metrics.profit).toMatchObject({ value: '70.00', previous: '48.00' });
        expect(json.data.metrics.margin.value).toBe(53.8);
      } finally {
        delete process.env['ANALYTICS_COST_ENABLED'];
      }
    });

    it('an inactive item stays analysable; an item without transactions returns zeros', async () => {
      expect((await detail(itemB)).json.data.item.status).toBe('inactive');
      const quiet = (await detail(itemA, `${EMPTY_RANGE}&compare=none`)).json.data;
      expect(quiet.metrics.netRevenue.value).toBe('0.00');
      expect(quiet.topCustomers).toEqual([]);
      expect(quiet.insight).toContain('no sales');
    });

    it('byMonth covers the last 12 months ending at the current month', async () => {
      const data = (await getItemDetail({ timeZone: FALLBACK_TIMEZONE }, itemA, { compare: 'none', granularity: 'day', datePreset: 'this_month' }, at('2019-06-20'))) as {
        byMonth: Array<{ month: string; netRevenue: string }>;
      };
      expect(data.byMonth.map(m => m.month)[0]).toBe('2018-07');
      expect(data.byMonth.at(-1)).toMatchObject({ month: '2019-06', netRevenue: '130.00' });
    });

    it('404 for an unknown or malformed id; 422 for a bad query', async () => {
      for (const id of [randomUUID(), 'not-a-uuid']) {
        const res = await detail(id);
        expect([res.status, res.json.error.code], id).toEqual([404, 'RESOURCE_NOT_FOUND']);
      }
      expect((await detail(itemA, 'granularity=hour')).status).toBe(422);
    });
  });

  describe('ANL-06 insights', () => {
    const actor = { timeZone: FALLBACK_TIMEZONE };
    const june = at('2019-06-30', 12);

    it('derives deterministic insights from the shared calculations', async () => {
      delete process.env['ANALYTICS_COST_ENABLED'];
      const data = (await getInsights(actor, { compare: 'previous_period', datePreset: 'this_month', limit: 10 }, june)) as {
        insufficientData: boolean; insights: Array<{ id: string; message: string }>; opportunities: unknown[]; generatedAt: string;
      };
      expect(data.insufficientData).toBe(false);
      const byId = Object.fromEntries(data.insights.map(i => [i.id, i.message]));
      expect(byId['rev_share_top_item']).toBe(`Beta ${tag} generated 56% of your revenue this month.`);
      expect(byId['expense_category_spike']).toBe(`Paper ${tag} expenses increased 100% this month.`);
      expect(byId['best_worst_weekday']).toContain('Monday is your strongest day');
      expect(byId['item_growing']).toContain(`Alpha ${tag}`);
      expect(byId['revenue_vs_previous']).toBe('Revenue increased 350% compared with the previous period.');
      expect(data.opportunities).toEqual([]);
      expect(data.generatedAt).toMatch(/\+05:30$/);
    });

    it('limit and kind filter the lists; results are cached for 10 minutes', async () => {
      const query = { compare: 'previous_period' as const, datePreset: 'this_month' as const };
      const limited = (await getInsights(actor, { ...query, limit: 2 }, june)) as { insights: unknown[] };
      expect(limited.insights).toHaveLength(2);
      const opportunities = (await getInsights(actor, { ...query, limit: 10, kind: 'opportunity' }, june)) as { insights: unknown[] };
      expect(opportunities.insights).toEqual([]);
      const first = (await getInsights(actor, { ...query, limit: 10 }, june)) as { generatedAt: string };
      const later = (await getInsights(actor, { ...query, limit: 10 }, new Date(june.getTime() + 5 * 60_000))) as { generatedAt: string };
      expect(later.generatedAt).toBe(first.generatedAt);
    });

    it('returns insufficientData with empty arrays when there are fewer than 14 days of history', async (ctx) => {
      if ((await findFirstActivityDate(db, FALLBACK_TIMEZONE)) !== '2019-05-10') {
        ctx.skip(); // the shared test DB holds older rows: history is legitimately long
      }
      const data = (await getInsights(actor, { compare: 'none', datePreset: 'today', limit: 10 }, at('2019-05-15'))) as {
        insufficientData: boolean; insights: unknown[]; opportunities: unknown[];
      };
      expect(data).toMatchObject({ insufficientData: true, insights: [], opportunities: [] });
    });

    it('the HTTP endpoint serves it with the dashboard widget query', async () => {
      const res = await call(insightsGet as THandler, '?datePreset=this_month&limit=3', tokens['admin']);
      expect(res.status).toBe(200);
      expect(res.json.data.insights.length).toBeLessThanOrEqual(3);
    });
  });
});
