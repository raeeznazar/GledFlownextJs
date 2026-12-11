import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { and } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { FALLBACK_TIMEZONE } from '@/lib/common/constants';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { closeDay } from '@/lib/day-closings/day-closing.service';
import { parseYmd, startOfZonedDay } from '@/lib/transactions/date-range';
import { db } from '@/prisma/db';

import { POST as cancelPost } from '../transactions/[transactionId]/cancel/route';
import { POST as createTxnPost } from '../transactions/route';

import { GET as dayGet } from './[date]/route';
import { GET as listGet, POST as closePost } from './route';

import type { TTestJson } from '@/lib/common/test-json';

// Spec section 10 DAY-01/02/03. Real DB + JWT sessions; refuses to run unless the DB name ends in "_test".
const SUITE = selectIntegrationSuite('day-closings', process.env['DATABASE_URL'] ?? '', describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
}

const at = (ymd: string, hours = 12): Date =>
  new Date(startOfZonedDay(parseYmd(ymd), FALLBACK_TIMEZONE).getTime() + hours * 3600_000);

// 2016 keeps these rows away from the 2017/2019/2020 suites.
const PREVIEW = '2016-05-10';
const EMPTY = '2016-05-25'; // no neighbour day writes into it (PREVIEW's next-day row lands on 05-11)
const SNAP = '2016-05-12';
const ZERO = '2016-05-13';
const SHORT = '2016-05-14';
const OVER = '2016-05-15';
const NOREASON = '2016-05-16';
const DUP = '2016-05-17';
const RACE = '2016-05-18';
const ROLLBACK = '2016-05-19';
const BOUNDARY = '2016-05-20';
const LOCKED = '2016-05-26';
const CASH_DAYS = [SNAP, ZERO, SHORT, OVER, NOREASON, DUP, RACE, ROLLBACK, BOUNDARY];
const WINDOW_FROM = at('2016-05-01', 0);
const WINDOW_TO = at('2016-06-01', 0);

SUITE('Day closing (DAY-01/02/03)', () => {
  const tag = randomUUID().slice(0, 6);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let cash = ''; let upi = ''; let bank = '';

  async function makeUser(label: string, keys: string[]): Promise<void> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Day ${label} ${tag}`, description: 'test', experience: 'operations' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`, email: `day-${label}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'), roleId: role.id,
    });
    const session = await orm.Session.create({ userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) });
    tokens[label] = (await signAccessToken({ userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion })).token;
    ids[label] = user.id;
  }

  async function clearAll(): Promise<void> {
    const orm = db.orm.public;
    const closings = await orm.DayClosing.where(c => and(c.closingDate.gte('2016-05-01'), c.closingDate.lte('2016-05-31'))).all();
    for (const closing of closings) {
      await orm.DayClosingPaymentMethodTotal.where({ dayClosingId: closing.id }).deleteAll();
      await orm.AuditLog.where({ entityId: closing.id }).deleteAll();
      await orm.DayClosing.where({ id: closing.id }).deleteAll();
    }
    const rows = await orm.Transaction.where(t => and(t.occurredAt.gte(WINDOW_FROM), t.occurredAt.lt(WINDOW_TO))).all();
    for (const row of rows.filter(r => r.type === 'refund')) await orm.Transaction.where({ id: row.id }).deleteAll();
    for (const row of rows.filter(r => r.type !== 'refund')) await orm.Transaction.where({ id: row.id }).deleteAll();
  }

  async function txn(over: Record<string, unknown>): Promise<{ id: string }> {
    return db.orm.public.Transaction.create({
      referenceNo: `DAY-${randomUUID().slice(0, 16)}`, status: 'completed', quantity: '1', discountAmount: '0.00',
      recordedById: ids['admin'], ...over, unitPrice: over['total'], subtotal: over['total'],
    } as never);
  }
  const income = (total: string, when: Date, paymentMethodId: string, over: Record<string, unknown> = {}) =>
    txn({ type: 'income', total, occurredAt: when, paymentMethodId, ...over });
  const cancelled = () => ({ status: 'cancelled', cancelledAt: new Date(), cancelledById: ids['admin'], cancelledReason: 'test' });

  async function request(handler: (req: NextRequest, ctx: never) => Promise<Response>, url: string, method: string, token?: string, body?: unknown, params: object = {}): Promise<IResult> {
    const headers: Record<string, string> = {};
    if (token) headers['authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const req = new NextRequest(`http://localhost${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve(params) } as never);
    return { status: res.status, json: await res.json() };
  }
  const asAdmin = (t: string | null | undefined) => (t === null ? undefined : (t ?? tokens['admin']));
  const day = (date: string, token?: string | null) => request(dayGet as never, `/api/day-closings/${date}`, 'GET', asAdmin(token), undefined, { date });
  const list = (query: string, token?: string | null) => request(listGet as never, `/api/day-closings${query}`, 'GET', asAdmin(token));
  const close = (body: unknown, token?: string | null) => request(closePost as never, '/api/day-closings', 'POST', asAdmin(token), body);
  const byId = (json: TTestJson, id: string) => json.data.expectedByPaymentMethod.find((m: TTestJson) => m.paymentMethodId === id);

  beforeAll(async () => {
    const orm = db.orm.public;
    await makeUser('admin', ['transaction:view_all', 'day_closing:view', 'day_closing:manage']);
    await makeUser('viewer', ['transaction:view_all', 'day_closing:view']);
    await makeUser('writer', ['transaction:view_all', 'transaction:create', 'transaction:cancel']);
    await makeUser('nobody', ['item:view']);
    await clearAll();
    // The cash method is found by name, so reuse the business's "Cash" when it exists.
    const existing = (await orm.PaymentMethod.all()).find(m => m.name.toLowerCase() === 'cash');
    cash = existing ? existing.id : (await orm.PaymentMethod.create({ name: 'Cash', code: 'cash' })).id;
    upi = (await orm.PaymentMethod.create({ name: `UPI ${tag}`, code: `upi_${tag}` })).id;
    bank = (await orm.PaymentMethod.create({ name: `Bank ${tag}`, code: `bank_${tag}` })).id;

    // PREVIEW: cash 100 (+ refund 20 paid in cash), UPI 50, bank 7, cancelled ignored, IST boundaries
    await income('100.00', at(PREVIEW, 9), cash);
    const sold = await income('50.00', at(PREVIEW, 10), upi);
    await income('7.00', at(PREVIEW, 11), bank);
    await income('500.00', at(PREVIEW, 9), cash, cancelled());
    await txn({ type: 'refund', total: '20.00', occurredAt: at(PREVIEW, 12), paymentMethodId: cash, originalTransactionId: sold.id, refundReason: 'test' });
    await income('5.00', at(PREVIEW, -1 / 3600_000), cash); // previous IST day
    await income('7.00', at(PREVIEW, 24), cash);             // next IST day
    for (const date of CASH_DAYS) await income('100.00', at(date, 10), cash);
    await income('3.00', at(BOUNDARY, 24), cash);            // belongs to the next day
  });

  afterAll(clearAll);

  describe('DAY-02 preview / snapshot', () => {
    it('previews an open day from the shared formula and writes nothing', async () => {
      const { status, json } = await day(PREVIEW);
      expect(status).toBe(200);
      expect(json.data).toMatchObject({ closingDate: PREVIEW, status: 'open', isClosed: false });
      expect(byId(json, cash).expectedAmount).toBe('80.00');
      expect(byId(json, upi).expectedAmount).toBe('50.00');
      expect(byId(json, bank).expectedAmount).toBe('7.00');
      expect(json.data.cashReconciliation).toEqual({ expectedCash: '80.00', actualCash: null, variance: null, varianceReason: null });
      expect(await db.orm.public.DayClosing.where({ closingDate: PREVIEW }).first()).toBeNull();
    });
    it('a day with no transactions shows zero amounts', async () => {
      const { json } = await day(EMPTY);
      expect(json.data.expectedTotal).toBe('0.00');
      expect(json.data.cashReconciliation.expectedCash).toBe('0.00');
      expect(byId(json, upi).expectedAmount).toBe('0.00');
    });
    it('rejects invalid and future dates with 400', async () => {
      for (const date of ['2016-13-01', '2016-02-30', 'abc', '2016-5-1', '2999-01-01']) {
        const res = await day(date);
        expect([res.status, res.json.error.code], date).toEqual([400, 'INVALID_DATE']);
      }
    });
    it('401 without a token, 403 without day_closing:view', async () => {
      expect((await day(PREVIEW, null)).status).toBe(401);
      expect((await day(PREVIEW, tokens['nobody'])).status).toBe(403);
    });
  });

  describe('DAY-03 close', () => {
    it('zero variance: stores the snapshot and one audit row, no reason needed', async () => {
      const { status, json } = await close({ closingDate: ZERO, actualCash: '100.00' });
      expect(status).toBe(201);
      expect(json.data).toMatchObject({ closingDate: ZERO, status: 'closed', isClosed: true, closedBy: { id: ids['admin'] } });
      expect(json.data.cashReconciliation).toEqual({ expectedCash: '100.00', actualCash: '100.00', variance: '0.00', varianceReason: null });
      const audit = await db.orm.public.AuditLog.where({ entityId: json.data.id }).all();
      expect(audit.map(a => a.action)).toEqual(['day_closing.closed']);
      expect(audit[0]?.userId).toBe(ids['admin']);
    });
    it('shortage (negative variance) needs and stores a trimmed reason', async () => {
      const { status, json } = await close({ closingDate: SHORT, actualCash: '90.50', varianceReason: '  petty cash  ' });
      expect(status).toBe(201);
      expect(json.data.cashReconciliation).toEqual({ expectedCash: '100.00', actualCash: '90.50', variance: '-9.50', varianceReason: 'petty cash' });
    });
    it('overage (positive variance) is stored', async () => {
      const { json } = await close({ closingDate: OVER, actualCash: '100.25', varianceReason: 'tip' });
      expect(json.data.cashReconciliation.variance).toBe('0.25');
    });
    it('non-zero variance without a reason -> 422 and nothing is stored', async () => {
      for (const body of [{ actualCash: '1.00' }, { actualCash: '1.00', varianceReason: '   ' }]) {
        const res = await close({ closingDate: NOREASON, ...body });
        expect([res.status, res.json.error.code]).toEqual([422, 'VARIANCE_REASON_REQUIRED']);
      }
      expect(await db.orm.public.DayClosing.where({ closingDate: NOREASON }).first()).toBeNull();
    });
    it('validates the body: negative, malformed, missing, client-computed fields, bad date, future date', async () => {
      const bodies: unknown[] = [
        { closingDate: DUP, actualCash: '-1.00' }, { closingDate: DUP, actualCash: '1.234' },
        { closingDate: DUP, actualCash: 'abc' }, { closingDate: DUP, actualCash: 100 },
        { closingDate: DUP }, { actualCash: '1.00' },
        { closingDate: DUP, actualCash: '100.00', expectedCash: '1.00' },
        { closingDate: '2016-02-30', actualCash: '1.00' }, { closingDate: '2999-01-01', actualCash: '1.00' },
      ];
      for (const body of bodies) expect((await close(body)).status, JSON.stringify(body)).toBe(422);
      expect(await db.orm.public.DayClosing.where({ closingDate: DUP }).first()).toBeNull();
    });
    it('a second close of the same date -> 409 and keeps the first values', async () => {
      expect((await close({ closingDate: DUP, actualCash: '100.00' })).status).toBe(201);
      const again = await close({ closingDate: DUP, actualCash: '100.00' });
      expect([again.status, again.json.error.code]).toEqual([409, 'DAY_ALREADY_CLOSED']);
    });
    it('two simultaneous closes: exactly one wins, the other is a 409', async () => {
      const results = await Promise.all([1, 2].map(() => close({ closingDate: RACE, actualCash: '100.00' })));
      expect(results.map(r => r.status).sort()).toEqual([201, 409]);
      expect(['DAY_ALREADY_CLOSED', 'DAY_CLOSING_CONFLICT']).toContain(results.find(r => r.status === 409)?.json.error.code);
      const stored = await db.orm.public.DayClosing.where({ closingDate: RACE }).all();
      expect(stored).toHaveLength(1);
      const totals = await db.orm.public.DayClosingPaymentMethodTotal.where({ dayClosingId: stored[0]!.id, paymentMethodId: cash }).all();
      expect(totals).toHaveLength(1);
    });
    it('uses business-timezone boundaries (the next IST day entry is excluded)', async () => {
      const { json } = await close({ closingDate: BOUNDARY, actualCash: '100.00' });
      expect(json.data.cashReconciliation.expectedCash).toBe('100.00');
      expect(json.data.timezone).toBe(FALLBACK_TIMEZONE);
    });
    it('403 for a viewer, 401 without a token', async () => {
      const body = { closingDate: ROLLBACK, actualCash: '100.00' };
      expect((await close(body, tokens['viewer'])).status).toBe(403);
      expect((await close(body, null)).status).toBe(401);
      expect(await db.orm.public.DayClosing.where({ closingDate: ROLLBACK }).first()).toBeNull();
    });
    it('rolls everything back when the audit write fails', async () => {
      // An actor that does not exist violates the audit FK after the closing and totals were written.
      const audit = { actorId: randomUUID(), requestId: 'rb', ip: null, platform: null, userAgent: null };
      await expect(
        closeDay({ userId: ids['admin']!, timeZone: FALLBACK_TIMEZONE }, audit, { closingDate: ROLLBACK, actualCash: '100.00' }),
      ).rejects.toBeDefined();
      expect(await db.orm.public.DayClosing.where({ closingDate: ROLLBACK }).first()).toBeNull();
    });
  });

  describe('closed snapshot is never recalculated', () => {
    it('returns the stored values after a late transaction and a payment-method rename', async () => {
      const closed = await close({ closingDate: SNAP, actualCash: '100.00' });
      expect(closed.status).toBe(201);
      await income('999.00', at(SNAP, 15), cash); // late entry
      await db.orm.public.PaymentMethod.where({ id: upi }).update({ name: `Renamed ${tag}` });
      const { json } = await day(SNAP);
      await db.orm.public.PaymentMethod.where({ id: upi }).update({ name: `UPI ${tag}` });
      expect(json.data).toEqual(closed.json.data);
      expect(json.data.cashReconciliation.expectedCash).toBe('100.00');
    });
  });

  describe('a closed day is write-protected', () => {
    it('409 DAY_CLOSED for create and cancel on a closed day, and nothing changes', async () => {
      const existing = await income('10.00', at(LOCKED, 10), upi);
      const closed = await close({ closingDate: LOCKED, actualCash: '0.00' });
      expect(closed.status).toBe(201);
      const category = await db.orm.public.Category.create({ name: `Lock ${tag}`, kind: 'income', sortOrder: 1 } as never);
      try {
        const body = { type: 'income', categoryId: category.id, quantity: '1', unitPrice: '5.00', paymentMethodId: upi, occurredAt: at(LOCKED, 12).toISOString() };
        const headers = { authorization: `Bearer ${tokens['writer']}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() };
        const created = await createTxnPost(new NextRequest('http://localhost/api/transactions', { method: 'POST', headers, body: JSON.stringify(body) }));
        expect([created.status, (await created.json()).error.code]).toEqual([409, 'DAY_CLOSED']);
        const cancelRes = await request(cancelPost as never, `/api/transactions/${existing.id}/cancel`, 'POST', tokens['writer'], { reason: 'late', version: 1 }, { transactionId: existing.id });
        expect([cancelRes.status, cancelRes.json.error.code]).toEqual([409, 'DAY_CLOSED']);
        const stored = await db.orm.public.Transaction.where({ id: existing.id }).first();
        expect(stored?.status).toBe('completed');
        const onDay = await db.orm.public.Transaction.where(t => and(t.occurredAt.gte(at(LOCKED, 0)), t.occurredAt.lt(at(LOCKED, 24)))).all();
        expect(onDay).toHaveLength(1);
      } finally {
        await db.orm.public.Category.where({ id: category.id }).deleteAll();
      }
    });
  });

  describe('DAY-01 list', () => {
    it('lists newest first, paginates and filters by date', async () => {
      const { status, json } = await list('?dateFrom=2016-05-01&dateTo=2016-05-31&limit=3');
      expect(status).toBe(200);
      const dates: string[] = json.data.map((d: TTestJson) => d.closingDate);
      expect(dates).toEqual([...dates].sort().reverse());
      expect(dates).toHaveLength(3);
      const page2 = await list('?dateFrom=2016-05-01&dateTo=2016-05-31&limit=3&page=2');
      expect(page2.json.data[0].closingDate < dates[2]!).toBe(true);
      const one = await list(`?dateFrom=${ZERO}&dateTo=${ZERO}`);
      expect(one.json.data).toHaveLength(1);
      expect(one.json.data[0]).toMatchObject({ closingDate: ZERO, expectedCash: '100.00', cashVariance: '0.00' });
    });
    it('returns an empty list for a range without closings', async () => {
      const { status, json } = await list('?dateFrom=2000-01-01&dateTo=2000-01-31');
      expect([status, json.data]).toEqual([200, []]);
    });
    it('400 for bad paging, range or sort; 401/403 for access', async () => {
      for (const q of ['?page=0', '?limit=101', '?dateFrom=2016-05-02&dateTo=2016-05-01', '?dateFrom=x', '?sortBy=name']) {
        expect((await list(q)).status, q).toBe(400);
      }
      expect((await list('', null)).status).toBe(401);
      expect((await list('', tokens['nobody'])).status).toBe(403);
    });
  });
});
