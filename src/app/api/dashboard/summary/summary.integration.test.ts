import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { and } from '@prisma/orm-postgres/orm-client';
import { SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { FALLBACK_TIMEZONE } from '@/lib/common/constants';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { parseYmd, startOfZonedDay } from '@/lib/transactions/date-range';
import { db } from '@/prisma/db';

import { POST as cancelPost } from '../../transactions/[transactionId]/cancel/route';
import { POST as refundPost } from '../../transactions/[transactionId]/refunds/route';
import { POST as createPost } from '../../transactions/route';
import { GET } from './route';

// Integration: real DB + real JWT sessions. Refuses to run unless the DB URL contains "test".
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('summary', databaseUrl, describe);

interface IResult {
  readonly status: number;
  readonly json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(
  handler: THandler,
  method: string,
  options: { token?: string; body?: unknown; query?: string; params?: Record<string, string>; headers?: Record<string, string> },
): Promise<IResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...options.headers };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  const req = new NextRequest(`http://localhost/api/x${options.query ?? ''}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const res = await handler(req, { params: Promise.resolve(options.params ?? {}) } as never);
  const text = await res.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json };
}

// A date far in the past keeps the fixtures isolated from every other suite's "now" data.
const DAY = '2020-03-15';
const PREV = '2020-03-14';
const WEEK_AGO = '2020-03-08';
const at = (ymd: string, offsetMs = 0): Date => new Date(startOfZonedDay(parseYmd(ymd), FALLBACK_TIMEZONE).getTime() + offsetMs);
const HOUR = 3600_000;

SUITE('Dashboard summary (DSH-01)', () => {
  const tag = randomUUID().slice(0, 6);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let cash = '';
  let upi = '';
  let categoryId = '';

  async function roleWith(label: string, keys: string[]): Promise<string> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Dsh ${label} ${tag}`, description: 'test', experience: 'operations' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    return role.id;
  }

  async function makeUser(label: string, roleId: string): Promise<void> {
    const orm = db.orm.public;
    const user = await orm.User.create({
      name: `${label} ${tag}`,
      email: `dsh-${label}-${randomUUID().slice(0, 6)}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'),
      roleId,
    });
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const { token } = await signAccessToken({ userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion });
    tokens[label] = token;
    ids[label] = user.id;
  }

  const summary = (query: string, token: string | undefined = tokens['admin']): Promise<IResult> =>
    call(GET as THandler, 'GET', { token, query });

  async function txn(over: Record<string, unknown>): Promise<{ id: string }> {
    return db.orm.public.Transaction.create({
      referenceNo: `DSH-${randomUUID().slice(0, 16)}`,
      status: 'completed',
      quantity: '1',
      discountAmount: '0.00',
      ...over,
      unitPrice: over['total'], subtotal: over['total'],
    } as never);
  }
  const income = (total: string, when: Date, by: string, pm = cash, over: Record<string, unknown> = {}) =>
    txn({ type: 'income', total, occurredAt: when, recordedById: ids[by], paymentMethodId: pm, ...over });
  const expense = (total: string, when: Date, by: string, pm = cash, over: Record<string, unknown> = {}) =>
    txn({ type: 'expense', total, occurredAt: when, recordedById: ids[by], paymentMethodId: pm, payeeName: 'Vendor', ...over });
  const refund = (original: string, total: string, when: Date, by: string, pm = upi, over: Record<string, unknown> = {}) =>
    txn({ type: 'refund', total, occurredAt: when, recordedById: ids[by], paymentMethodId: pm, originalTransactionId: original, refundReason: 'test', ...over });
  const cancelled = { status: 'cancelled', cancelledAt: new Date(), cancelledById: undefined as unknown, cancelledReason: 'test' };

  beforeAll(async () => {
    const orm = db.orm.public;
    const all = ['dashboard:view', 'analytics:view', 'transaction:view_all'];
    await makeUser('admin', await roleWith('admin', all));
    await makeUser('staffA', await roleWith('staffA', ['dashboard:view', 'transaction:view_own']));
    await makeUser('staffB', await roleWith('staffB', ['dashboard:view', 'transaction:view_own']));
    await makeUser('noDash', await roleWith('noDash', ['analytics:view', 'transaction:view_all']));
    await makeUser('noAnalytics', await roleWith('noAnalytics', ['dashboard:view', 'transaction:view_all']));
    await makeUser('noViewAll', await roleWith('noViewAll', ['dashboard:view', 'analytics:view', 'transaction:view_own']));
    await makeUser('dashOnly', await roleWith('dashOnly', ['dashboard:view']));
    await makeUser('writer', await roleWith('writer', [...all, 'transaction:create', 'transaction:cancel']));
    cash = (await orm.PaymentMethod.create({ name: `Cash ${tag}`, code: `cash_${tag}` })).id;
    upi = (await orm.PaymentMethod.create({ name: `UPI ${tag}`, code: `upi_${tag}` })).id;
    categoryId = (await orm.Category.create({ name: `DshCat ${tag}`, kind: 'income', sortOrder: 1 })).id;
    cancelled.cancelledById = ids['admin'];

    // Isolation from earlier runs of this very suite.
    const old = await orm.Transaction.where(t => and(t.occurredAt.gte(at('2020-03-01')), t.occurredAt.lt(at('2020-04-01')))).all();
    for (const row of old.filter(r => r.type === 'refund')) await orm.Transaction.where({ id: row.id }).delete();
    for (const row of old.filter(r => r.type !== 'refund')) await orm.Transaction.where({ id: row.id }).delete();

    // --- the requested day (2020-03-15) ---
    await income('100.00', at(DAY, 9 * HOUR), 'admin');
    await income('50.50', at(DAY, 10 * HOUR), 'staffA');
    const upiIncome = await income('200.00', at(DAY, 11 * HOUR), 'staffA', upi);
    await income('1.00', at(DAY, 0), 'staffB');                     // exactly at local midnight: included
    await income('2.00', at(DAY, -1), 'staffB');                    // 1 ms earlier: belongs to the previous day
    await income('4.00', at(DAY, 24 * HOUR), 'staffB');             // next local midnight: excluded
    await income('80.00', at(DAY, 12 * HOUR), 'staffA', upi, cancelled);          // cancelled: excluded
    await expense('30.00', at(DAY, 13 * HOUR), 'admin');
    await expense('10.10', at(DAY, 14 * HOUR), 'staffB');
    await expense('99.00', at(DAY, 15 * HOUR), 'staffB', cash, cancelled);        // cancelled: excluded
    // Refund dated the requested day for a sale from the previous day: counted on the refund's own date.
    const prevUpi = await income('40.00', at(PREV, 9 * HOUR), 'admin', upi);
    await refund(prevUpi.id, '25.00', at(DAY, 15 * HOUR), 'staffA');
    await refund(prevUpi.id, '5.00', at(DAY, 16 * HOUR), 'staffA', upi, cancelled);
    // A refund dated the day AFTER, against a sale of the requested day: not part of the requested day.
    await refund(upiIncome.id, '10.00', at(DAY, 30 * HOUR), 'staffA');

    // --- previous day (2020-03-14) ---
    await income('60.10', at(PREV, 10 * HOUR), 'admin');
    await expense('20.00', at(PREV, 11 * HOUR), 'admin');
    // --- same weekday last week (2020-03-08) ---
    await income('10.00', at(WEEK_AGO, 10 * HOUR), 'admin');
  });

  describe('authentication and validation', () => {
    it('401 without or with a garbage token, 403 without dashboard:view', async () => {
      expect((await summary(`?date=${DAY}`, '')).status).toBe(401);
      expect((await summary(`?date=${DAY}`, 'garbage')).status).toBe(401);
      const denied = await summary(`?date=${DAY}`, tokens['noDash']);
      expect([denied.status, denied.json.error.code]).toEqual([403, 'PERMISSION_DENIED']);
    });
    it('401 for a genuinely expired token (valid signature, past exp)', async () => {
      const session = await db.orm.public.Session.create({
        userId: ids['admin'] as string, tokenHash: randomUUID(), familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 3600_000),
      });
      const expired = await new SignJWT({ sid: session.id, pv: 0 })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(ids['admin'] as string)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
        .sign(new TextEncoder().encode(process.env['JWT_SECRET']));
      const res = await summary(`?date=${DAY}`, expired);
      expect([res.status, res.json.error.code]).toEqual([401, 'AUTH_TOKEN_EXPIRED']);
    });
    it('422 for bad dates and compare values; a future date is refused', async () => {
      for (const bad of ['date=2026-9-1', 'date=2026-02-30', 'date=nope', 'compare=weekly', 'date=2099-01-01']) {
        const res = await summary(`?${bad}`);
        expect(res.status, bad).toBe(422);
        expect(res.json.error.code).toBe('VALIDATION_FAILED');
      }
    });
    it('defaults to today in the business timezone with previous_day', async () => {
      const res = await summary('');
      expect(res.status).toBe(200);
      expect(res.json.data.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(res.json.data.comparison.mode).toBe('previous_day');
      expect(res.json.data.asOf).toMatch(/[+-]\d{2}:\d{2}$/);
      expect(res.json.meta.requestId).toBeTruthy();
    });
  });

  describe('financials (admin)', () => {
    it('computes sales, refunds, net, expenses, estimated profit and previous-day comparison exactly', async () => {
      const res = await summary(`?date=${DAY}`);
      expect(res.status).toBe(200);
      const { financials, scope, comparison } = res.json.data;
      expect(scope).toBe('all');
      expect(financials.sales).toEqual({ value: '351.50', previous: '102.10', changePct: 244.3, direction: 'up' });
      // Refunds use their own date: only the 25.00 refund of a previous-day sale counts; cancelled and next-day ones do not.
      expect(financials.refunds).toEqual({ value: '25.00', previous: '0.00', changePct: null, direction: 'up' });
      expect(financials.netRevenue.value).toBe('326.50');
      expect(financials.netRevenue.previous).toBe('102.10');
      expect(financials.expenses).toMatchObject({ value: '40.10', previous: '20.00', direction: 'up', changePct: 100.5 });
      expect(financials.profit).toMatchObject({ value: '286.40', previous: '82.10', direction: 'up' });
      expect(Object.keys(financials).sort()).toEqual(['collection', 'expenses', 'netRevenue', 'profit', 'refunds', 'sales']);
      expect(comparison.mode).toBe('previous_day');
      expect(comparison.previousRange.from).toMatch(/^2020-03-14T00:00:00/);
    });
    it('collection = income − refunds by payment method, summing to net revenue (no double counting)', async () => {
      const { collection, netRevenue } = (await summary(`?date=${DAY}`)).json.data.financials;
      expect(collection.total).toBe('326.50');
      expect(collection.total).toBe(netRevenue.value);
      expect(collection.byPaymentMethod).toEqual([
        { paymentMethod: { id: upi, name: `UPI ${tag}` }, amount: '175.00' },
        { paymentMethod: { id: cash, name: `Cash ${tag}` }, amount: '151.50' },
      ]);
    });
    it('supports same_day_last_week and compare=none', async () => {
      const week = (await summary(`?date=${DAY}&compare=same_day_last_week`)).json.data;
      expect(week.financials.sales).toMatchObject({ value: '351.50', previous: '10.00', changePct: 3415, direction: 'up' });
      expect(week.comparison.previousRange.from).toMatch(/^2020-03-08T00:00:00/);
      const none = (await summary(`?date=${DAY}&compare=none`)).json.data;
      expect(none.financials.sales).toEqual({ value: '351.50', previous: null, changePct: null, direction: null });
      expect(none.comparison).toEqual({ mode: 'none', previousRange: null });
    });
    it('previous = 0 yields null changePct', async () => {
      // The day before the previous day has no sales at all.
      const res = (await summary(`?date=${PREV}`)).json.data.financials;
      expect(res.sales.previous).toBe('0.00');
      expect(res.sales.changePct).toBeNull();
      expect(res.sales.direction).toBe('up');
    });
    it('keeps cents exact (no float drift) when many small amounts are summed', async () => {
      const day = '2020-03-20';
      for (let i = 0; i < 30; i += 1) await income('0.10', at(day, (i + 1) * 60_000), 'admin');
      const res = (await summary(`?date=${day}&compare=none`)).json.data.financials;
      expect(res.sales.value).toBe('3.00');
      await db.orm.public.Transaction.where(t => and(t.occurredAt.gte(at(day)), t.occurredAt.lt(at(day, 24 * HOUR)))).delete();
    });
  });

  describe('activity and scope', () => {
    it('admin sees the whole business; recordedByMeCount counts only their own rows', async () => {
      const { activity, scope } = (await summary(`?date=${DAY}`)).json.data;
      expect(scope).toBe('all');
      // income: 100, 50.50, 200, 1.00; expense: 30, 10.10; refund: 25 (cancelled/other-day rows excluded)
      expect(activity).toEqual({ transactionCount: 7, incomeCount: 4, expenseCount: 2, refundCount: 1, recordedByMeCount: 2 });
    });
    it('staff see only their own rows and no financials key at all', async () => {
      const a = (await summary(`?date=${DAY}`, tokens['staffA'])).json.data;
      expect(a.scope).toBe('own');
      expect(a.activity).toEqual({ transactionCount: 3, incomeCount: 2, expenseCount: 0, refundCount: 1, recordedByMeCount: 3 });
      expect(a).not.toHaveProperty('financials');
      const b = (await summary(`?date=${DAY}`, tokens['staffB'])).json.data;
      expect(b.activity).toEqual({ transactionCount: 2, incomeCount: 1, expenseCount: 1, refundCount: 0, recordedByMeCount: 2 });
    });
    it('a client-supplied recordedById cannot widen the scope', async () => {
      const res = await summary(`?date=${DAY}&recordedById=${ids['admin']}&scope=all`, tokens['staffA']);
      expect(res.json.data.scope).toBe('own');
      expect(res.json.data.activity.transactionCount).toBe(3);
    });
  });

  describe('permission-shaped sections', () => {
    it('omits financials without analytics:view, and without transaction:view_all', async () => {
      const noAnalytics = (await summary(`?date=${DAY}`, tokens['noAnalytics'])).json.data;
      expect(noAnalytics).not.toHaveProperty('financials');
      expect(noAnalytics.activity.transactionCount).toBe(7);
      expect(noAnalytics.scope).toBe('all');
      const noViewAll = (await summary(`?date=${DAY}`, tokens['noViewAll'])).json.data;
      expect(noViewAll).not.toHaveProperty('financials');
      expect(noViewAll.scope).toBe('own');
    });
    it('omits activity (not zeroed) when the caller has no transaction read permission', async () => {
      const res = (await summary(`?date=${DAY}`, tokens['dashOnly'])).json.data;
      expect(res).not.toHaveProperty('activity');
      expect(res).not.toHaveProperty('financials');
      expect(res.scope).toBeNull();
    });
  });

  describe('cache', () => {
    it('serves repeats from the 30 s cache, isolates users and shapes, and never leaks financials', async () => {
      const day = '2020-03-21';
      const first = (await summary(`?date=${day}`, tokens['staffA'])).json.data;
      expect(first.activity.transactionCount).toBe(0);
      // Bypass the service (no invalidation): a cached answer stays stale ...
      await income('5.00', at(day, HOUR), 'staffA');
      expect((await summary(`?date=${day}`, tokens['staffA'])).json.data.activity.transactionCount).toBe(0);
      // ... another user and another permission shape compute their own answers.
      expect((await summary(`?date=${day}`, tokens['staffB'])).json.data.activity.transactionCount).toBe(0);
      const adminView = (await summary(`?date=${day}`)).json.data;
      expect(adminView.activity.transactionCount).toBe(1);
      expect(adminView.financials.sales.value).toBe('5.00');
      const staffAgain = (await summary(`?date=${day}`, tokens['staffA'])).json.data;
      expect(staffAgain).not.toHaveProperty('financials');
            await db.orm.public.Transaction.where(t => and(t.occurredAt.gte(at(day)), t.occurredAt.lt(at(day, 24 * HOUR)))).delete();
    });

    it('is invalidated by transaction create, refund and cancel through the real API', async () => {
      const today = (await summary('?compare=none', tokens['writer'])).json.data.date as string;
      const read = async () => (await summary(`?date=${today}&compare=none`, tokens['writer'])).json.data;
      const before = await read();
      expect((await read()).asOf).toBe(before.asOf); // cache hit: identical snapshot

      const key = (): Record<string, string> => ({ 'idempotency-key': randomUUID() });
      const created = await call(createPost as THandler, 'POST', {
        token: tokens['writer'], headers: key(),
        body: { type: 'income', categoryId, quantity: '1', unitPrice: '12.00', paymentMethodId: cash },
      });
      expect(created.status).toBe(201);
      // Other test files write "today" rows concurrently, so exact deltas are asserted on the
      // writer's own rows (recordedByMeCount) and money only as a lower bound.
      const mine = (d: { activity: { recordedByMeCount: number } }): number => d.activity.recordedByMeCount;
      const afterCreate = await read();
      expect(mine(afterCreate)).toBe(mine(before) + 1);
      expect(Number(afterCreate.financials.sales.value)).toBeGreaterThanOrEqual(Number(before.financials.sales.value) + 12);

      const refunded = await call(refundPost as THandler, 'POST', {
        token: tokens['writer'], headers: key(), params: { transactionId: created.json.data.id },
        body: { amount: '5.00', reason: 'test refund', paymentMethodId: cash },
      });
      expect(refunded.status).toBe(201);
      const afterRefund = await read();
      expect(mine(afterRefund)).toBe(mine(afterCreate) + 1);
      expect(afterRefund.activity.refundCount).toBeGreaterThanOrEqual(before.activity.refundCount + 1);
      expect(Number(afterRefund.financials.refunds.value)).toBeGreaterThanOrEqual(Number(before.financials.refunds.value) + 5);

      const second = await call(createPost as THandler, 'POST', {
        token: tokens['writer'], headers: key(),
        body: { type: 'income', categoryId, quantity: '1', unitPrice: '7.00', paymentMethodId: cash },
      });
      expect(second.status).toBe(201);
      const beforeCancel = await read();
      expect(mine(beforeCancel)).toBe(mine(afterRefund) + 1);
      const cancel = await call(cancelPost as THandler, 'POST', {
        token: tokens['writer'], params: { transactionId: second.json.data.id },
        body: { reason: 'entered by mistake', version: 1 },
      });
      expect(cancel.status).toBe(200);
      const afterCancel = await read();
      expect(mine(afterCancel)).toBe(mine(beforeCancel) - 1);
    });
  });
});
