import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { and } from '@prisma/orm-postgres/orm-client';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { FALLBACK_TIMEZONE } from '@/lib/common/constants';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { parseYmd, startOfZonedDay } from '@/lib/transactions/date-range';
import { toDecimal } from '@/lib/transactions/money';
import { db } from '@/prisma/db';

import { GET as summaryGet } from '../dashboard/summary/route';
import { GET as transactionsGet } from '../transactions/route';
import { GET as breakdownGet } from './breakdown/route';

import type { TTestJson } from '@/lib/common/test-json';

// Section 10 (Collections): derived from income/refund transactions, no collections table.
// Integration: real DB + JWT sessions; refuses to run unless the DB name ends with "_test".
const SUITE = selectIntegrationSuite('collections', process.env['DATABASE_URL'] ?? '', describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(handler: THandler, query: string, token?: string): Promise<IResult> {
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  const req = new NextRequest(`http://localhost/api/x${query}`, { method: 'GET', headers });
  const res = await handler(req, { params: Promise.resolve({}) } as never);
  return { status: res.status, json: await res.json() };
}

// 2017 keeps these rows away from the analytics (2019), dashboard (2020) and "now" suites.
const DAY = '2017-03-15';
const at = (ymd: string, hours = 12): Date =>
  new Date(startOfZonedDay(parseYmd(ymd), FALLBACK_TIMEZONE).getTime() + hours * 3600_000);
const WINDOW_FROM = at('2017-02-01', 0);
const WINDOW_TO = at('2017-06-01', 0);

SUITE('Collections (spec section 10)', () => {
  const tag = randomUUID().slice(0, 6);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let cash = ''; let upi = ''; let bank = ''; let i2 = '';

  async function makeUser(label: string, keys: string[]): Promise<void> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Col ${label} ${tag}`, description: 'test', experience: 'operations' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`, email: `col-${label}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'), roleId: role.id,
    });
    const session = await orm.Session.create({ userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) });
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
      referenceNo: `COL-${randomUUID().slice(0, 16)}`, status: 'completed', quantity: '1', discountAmount: '0.00',
      recordedById: ids['admin'], ...over, unitPrice: over['total'], subtotal: over['total'],
    } as never);
  }
  const income = (total: string, when: Date, paymentMethodId: string, over: Record<string, unknown> = {}) =>
    txn({ type: 'income', total, occurredAt: when, paymentMethodId, ...over });
  const refund = (original: string, total: string, when: Date, paymentMethodId: string, over: Record<string, unknown> = {}) =>
    txn({ type: 'refund', total, occurredAt: when, paymentMethodId, originalTransactionId: original, refundReason: 'test', ...over });
  const cancelledFields = () => ({ status: 'cancelled', cancelledAt: new Date(), cancelledById: ids['admin'], cancelledReason: 'test' });

  beforeAll(async () => {
    const orm = db.orm.public;
    await makeUser('admin', ['dashboard:view', 'analytics:view', 'transaction:view_all']);
    await makeUser('dashOnly', ['dashboard:view']);
    await makeUser('nobody', ['item:view']);
    await clearWindow();
    cash = (await orm.PaymentMethod.create({ name: `Cash ${tag}`, code: `cash_${tag}` })).id;
    upi = (await orm.PaymentMethod.create({ name: `UPI ${tag}`, code: `upi_${tag}` })).id;
    bank = (await orm.PaymentMethod.create({ name: `Bank ${tag}`, code: `bank_${tag}` })).id;

    await income('100.00', at(DAY, 9), cash);
    i2 = (await income('200.50', at(DAY, 10), upi)).id;
    await income('0.10', at(DAY, 11), bank);
    await income('0.20', at(DAY, 11.5), bank);
    await income('500.00', at(DAY, 9), cash, cancelledFields());                       // cancelled sale
    // refund of the UPI sale, paid back in CASH: counts under cash, not under the original's UPI
    await refund(i2, '50.25', at(DAY, 12), cash);
    await refund(i2, '10.00', at(DAY, 13), upi, cancelledFields());                     // cancelled refund
    // sale ten days earlier, refunded on DAY (counted on the refund's own date)
    const old = await income('80.00', at('2017-03-10', 10), cash);
    await refund(old.id, '30.00', at(DAY, 14), upi);
    await txn({ type: 'expense', total: '999.00', occurredAt: at(DAY, 9), paymentMethodId: cash, payeeName: 'Vendor' }); // never collection
    // timezone boundaries (IST): last millisecond of the previous day / first instant of the next
    await income('5.00', at(DAY, -1 / 3600_000), cash);
    await income('7.00', at(DAY, 24), cash);
  });

  afterAll(async () => {
    await clearWindow();
  });

  const asAdmin = (token: string | null | undefined): string | undefined => (token === null ? undefined : (token ?? tokens['admin']));
  const summary = (query: string, token?: string | null) => call(summaryGet as THandler, `?${query}`, asAdmin(token));
  const breakdown = (query: string, token?: string | null) => call(breakdownGet as THandler, `?${query}`, asAdmin(token));
  const list = (query: string, token?: string | null) => call(transactionsGet as THandler, `?${query}`, asAdmin(token));

  describe('DSH-01 financials.collection', () => {
    it('= income - refunds by payment method, cancelled and expenses excluded, exact decimals', async () => {
      const { status, json } = await summary(`date=${DAY}&compare=none`);
      expect(status).toBe(200);
      const { collection, netRevenue } = json.data.financials;
      expect(collection).toEqual({
        total: '220.55',
        byPaymentMethod: [
          { paymentMethod: { id: upi, name: `UPI ${tag}` }, amount: '170.50' },
          { paymentMethod: { id: cash, name: `Cash ${tag}` }, amount: '49.75' },
          { paymentMethod: { id: bank, name: `Bank ${tag}` }, amount: '0.30' },
        ],
      });
      expect(collection.total).toBe(netRevenue.value); // Phase 1: sales are paid in full
    });

    it('uses the business-timezone day boundaries', async () => {
      expect((await summary('date=2017-03-14&compare=none')).json.data.financials.collection.total).toBe('5.00');
      expect((await summary('date=2017-03-16&compare=none')).json.data.financials.collection.total).toBe('7.00');
      // the refund belongs to the day it was made, not to the sale's day
      expect((await summary('date=2017-03-10&compare=none')).json.data.financials.collection.total).toBe('80.00');
    });

    it('an empty day is a zero collection with no methods', async () => {
      const { collection } = (await summary('date=2017-04-10&compare=none')).json.data.financials;
      expect(collection).toEqual({ total: '0.00', byPaymentMethod: [] });
    });

    it('matches Analytics (income - refund by payment method) for the same day', async () => {
      const range = `dateFrom=${DAY}&dateTo=${DAY}&compare=none&dimension=paymentMethod`;
      const [inc, ref, dash] = await Promise.all([
        breakdown(`type=income&${range}`), breakdown(`type=refund&${range}`), summary(`date=${DAY}&compare=none`),
      ]);
      const net = new Map<string, ReturnType<typeof toDecimal>>();
      for (const row of inc.json.data.rows) net.set(row.key, toDecimal(row.value));
      for (const row of ref.json.data.rows) net.set(row.key, (net.get(row.key) ?? toDecimal('0')).minus(toDecimal(row.value)));
      const fromDashboard = Object.fromEntries(dash.json.data.financials.collection.byPaymentMethod.map((m: { paymentMethod: { id: string }; amount: string }) => [m.paymentMethod.id, m.amount]));
      for (const [key, value] of net) expect(fromDashboard[key], key).toBe(value.toFixed(2));
      expect(Object.keys(fromDashboard).sort()).toEqual([...net.keys()].sort());
    });

    it('matches an independent sum over the transaction rows', async () => {
      const rows = await db.orm.public.Transaction.where(t => and(t.occurredAt.gte(at(DAY, 0)), t.occurredAt.lt(at(DAY, 24)))).all();
      const live = rows.filter(r => r.status !== 'cancelled' && r.type !== 'expense');
      const total = live.reduce((acc, r) => (r.type === 'income' ? acc.plus(toDecimal(String(r.total))) : acc.minus(toDecimal(String(r.total)))), toDecimal('0'));
      expect((await summary(`date=${DAY}&compare=none`)).json.data.financials.collection.total).toBe(total.toFixed(2));
    });
  });

  describe('ANL-03 by payment method', () => {
    const one = `dateFrom=${DAY}&dateTo=${DAY}&dimension=paymentMethod`;

    it('income by payment method (cancelled sales excluded, deterministic order, shares)', async () => {
      const { json } = await breakdown(`type=income&${one}&compare=none`);
      expect(json.data.total).toBe('300.80');
      expect(json.data.rows.map((r: { key: string; value: string; count: number }) => [r.key, r.value, r.count])).toEqual([
        [upi, '200.50', 1], [cash, '100.00', 1], [bank, '0.30', 2],
      ]);
      expect(json.data.rows[0].sharePct).toBe(66.7);
      expect(json.data.otherValue).toBe('0.00');
    });

    it('refunds are counted under the method they were paid through, once each, cancelled excluded', async () => {
      const { json } = await breakdown(`type=refund&${one}&compare=none`);
      expect(json.data.total).toBe('80.25');
      expect(json.data.rows.map((r: { key: string; value: string }) => [r.key, r.value])).toEqual([[upi, '30.00'], [cash, '50.25']].sort((a, b) => Number(b[1]) - Number(a[1])));
      expect(json.data.rows).toHaveLength(2);
    });

    it('previous-period comparison uses the shared range resolver', async () => {
      const { json } = await breakdown(`type=income&${one}&compare=previous_period`);
      const cashRow = json.data.rows.find((r: { key: string }) => r.key === cash);
      expect(cashRow).toMatchObject({ previous: '5.00', changePct: 1900 }); // 2017-03-14 had 5.00 in cash
    });

    it('date filtering and empty results', async () => {
      const earlier = (await breakdown('type=income&dateFrom=2017-03-10&dateTo=2017-03-10&dimension=paymentMethod&compare=none')).json.data;
      expect(earlier.rows.map((r: { key: string; value: string }) => [r.key, r.value])).toEqual([[cash, '80.00']]);
      const empty = (await breakdown('type=refund&dateFrom=2017-04-10&dateTo=2017-04-11&dimension=paymentMethod&compare=none')).json.data;
      expect(empty).toMatchObject({ total: '0.00', rows: [], otherValue: '0.00' });
    });

    it('limit puts the remainder in otherValue; total = rows + otherValue', async () => {
      const { data } = (await breakdown(`type=income&${one}&compare=none&limit=1`)).json;
      expect(data.rows).toHaveLength(1);
      expect(data.otherValue).toBe('100.30');
      expect(toDecimal(data.rows[0].value).plus(toDecimal(data.otherValue)).toFixed(2)).toBe(data.total);
    });

    it('422 for bad input', async () => {
      expect((await breakdown('type=cash&dimension=paymentMethod')).status).toBe(422);
      expect((await breakdown('type=income&dimension=paymentMethod&datePreset=forever')).status).toBe(422);
    });
  });

  describe('TXN-01 transactions contributing to a collection', () => {
    const base = `type=income,refund&dateFrom=${DAY}&dateTo=${DAY}`;
    const live = 'status=completed,partially_refunded,refunded';

    it('filters by type, date range and payment method; cancelled excluded with the status filter', async () => {
      const { status, json } = await list(`${base}&paymentMethodId=${cash}&${live}&limit=100`);
      expect(status).toBe(200);
      const rows = json.data as Array<{ type: string; total: string; status: string; paymentMethod: { id: string } }>;
      expect(rows.every(r => r.paymentMethod.id === cash && r.status !== 'cancelled')).toBe(true);
      expect(rows.map(r => r.type).sort()).toEqual(['income', 'refund']);
      // listed income - listed refunds == the dashboard's cash collection (same attribution)
      const net = rows.reduce((acc, r) => (r.type === 'income' ? acc.plus(toDecimal(r.total)) : acc.minus(toDecimal(r.total))), toDecimal('0'));
      expect(net.toFixed(2)).toBe('49.75');
    });

    it('lists the refund under its own payment method too', async () => {
      const { json } = await list(`${base}&paymentMethodId=${upi}&${live}`);
      expect(json.data.map((r: { type: string; total: string }) => [r.type, r.total]).sort()).toEqual([['income', '200.50'], ['refund', '30.00']]);
    });

    it('expenses are not part of a type=income,refund list', async () => {
      const { json } = await list(`${base}&${live}&limit=100`);
      expect(json.data.some((r: { type: string }) => r.type === 'expense')).toBe(false);
    });

    it('paginates and sorts', async () => {
      const page = await list(`${base}&${live}&limit=2&page=2&sortBy=total&sortOrder=asc`);
      expect(page.json.meta).toMatchObject({ page: 2, limit: 2, total: 6 });
      const all = (await list(`${base}&${live}&limit=100&sortBy=total&sortOrder=asc`)).json.data.map((r: { total: string }) => Number(r.total));
      expect(all).toEqual([...all].sort((a, b) => a - b));
    });

    it('422/400 for a malformed payment method id', async () => {
      expect([400, 422]).toContain((await list(`${base}&paymentMethodId=nope`)).status);
    });
  });

  describe('security', () => {
    const calls: Array<[string, (token?: string | null) => Promise<IResult>]> = [
      ['dashboard summary', token => summary(`date=${DAY}`, token)],
      ['analytics breakdown', token => breakdown(`type=income&dimension=paymentMethod&${'dateFrom=' + DAY}&dateTo=${DAY}`, token)],
      ['transactions list', token => list(`type=income,refund&dateFrom=${DAY}&dateTo=${DAY}`, token)],
    ];
    for (const [name, run] of calls) {
      it(`${name}: 401 without or with an invalid token`, async () => {
        expect((await run(null)).status).toBe(401);
        expect((await run('not-a-jwt')).status).toBe(401);
      });
      it(`${name}: 403 without the required permission`, async () => {
        const res = await run(tokens['nobody']);
        expect([res.status, res.json.error.code]).toEqual([403, 'PERMISSION_DENIED']);
      });
    }

    it('401 AUTH_TOKEN_EXPIRED for an expired token', async () => {
      const session = await db.orm.public.Session.create({ userId: ids['admin'] as string, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) });
      const expired = await new SignJWT({ sid: session.id, pv: 0 }).setProtectedHeader({ alg: 'HS256' }).setSubject(ids['admin'] as string)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 7200).setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
        .sign(new TextEncoder().encode(process.env['JWT_SECRET']));
      const res = await summary(`date=${DAY}`, expired);
      expect([res.status, res.json.error.code]).toEqual([401, 'AUTH_TOKEN_EXPIRED']);
    });

    it('dashboard:view alone never reveals collection (financials omitted, not zeroed)', async () => {
      const res = await summary(`date=${DAY}&compare=none`, tokens['dashOnly']);
      expect(res.status).toBe(200);
      expect(res.json.data).not.toHaveProperty('financials');
    });

    it('breakdown needs analytics:view (dashboard:view is not enough)', async () => {
      expect((await breakdown('type=income&dimension=paymentMethod', tokens['dashOnly'])).status).toBe(403);
    });
  });
});
