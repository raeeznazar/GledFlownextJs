import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { GET as exportGet } from './export/route';
import { GET as listGet, POST as createPost } from './route';
import { POST as cancelPost } from './[transactionId]/cancel/route';
import { POST as refundPost } from './[transactionId]/refunds/route';
import { DELETE as deleteHandler, GET as detailGet, PATCH as editPatch } from './[transactionId]/route';

// Integration: real database + real JWT sessions. Requires a MIGRATED and SEEDED *test*
// database (npm run seed; npx tsx src/prisma/seed-txn-fixtures.ts). Refuses to run elsewhere.
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('transactions', databaseUrl, describe);

interface ICall {
  readonly token?: string;
  readonly body?: unknown;
  readonly key?: string | null;
  readonly query?: string;
  readonly id?: string;
}

interface IResult {
  readonly status: number;
  readonly json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly headers: Headers;
  readonly res: Response;
}

const BASE = 'http://localhost/api/transactions';
const params = (id: string): { params: Promise<{ transactionId: string }> } => ({
  params: Promise.resolve({ transactionId: id }),
});

async function call(
  handler: (req: NextRequest, ctx: never) => Promise<Response>,
  method: string,
  suffix: string,
  options: ICall,
): Promise<IResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  if (options.key !== null && options.key !== undefined) headers['idempotency-key'] = options.key;
  const req = new NextRequest(`${BASE}${suffix}${options.query ?? ''}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const res = await handler(req, (options.id ? params(options.id) : undefined) as never);
  const text = await res.clone().text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, headers: res.headers, res };
}

SUITE('Transactions API (TXN-01..TXN-07)', () => {
  const tag = randomUUID().slice(0, 8);
  let admin = '';
  let adminId = '';
  let staffA = '';
  let staffAId = '';
  let staffB = '';
  let staffBId = '';
  let exporter = '';
  let ids: {
    incomeCat: string; expenseCat: string; sub: string; otherSub: string; item: string;
    customer: string; cash: string; upi: string; inactiveCat: string; inactiveSub: string;
    inactiveItem: string; inactiveCustomer: string; inactivePm: string; otherItem: string;
  };

  const newKey = (): string => randomUUID();
  const incomeBody = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'income',
    categoryId: ids.incomeCat,
    subcategoryId: ids.sub,
    itemId: ids.item,
    customerId: ids.customer,
    quantity: '30',
    unitPrice: '15.00',
    discountAmount: '0.00',
    paymentMethodId: ids.cash,
    remarks: `t-${tag}`,
    printBill: true,
    ...over,
  });
  const expenseBody = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'expense',
    categoryId: ids.expenseCat,
    payeeName: 'Kerala Paper Traders',
    amount: '3200.00',
    paymentMethodId: ids.cash,
    remarks: `t-${tag}`,
    ...over,
  });
  const createIncome = async (over: Record<string, unknown> = {}, token = admin): Promise<IResult> =>
    call(createPost, 'POST', '', { token, key: newKey(), body: incomeBody(over) });
  const createExpense = async (over: Record<string, unknown> = {}, token = admin): Promise<IResult> =>
    call(createPost, 'POST', '', { token, key: newKey(), body: expenseBody(over) });
  const refund = async (id: string, over: Record<string, unknown> = {}, token = admin): Promise<IResult> =>
    call(refundPost, 'POST', `/${id}/refunds`, {
      token, key: newKey(), id,
      body: { amount: '150.00', reason: 'smudged prints', paymentMethodId: ids.cash, ...over },
    });
  const detail = async (id: string, token = admin): Promise<IResult> =>
    call(detailGet, 'GET', `/${id}`, { token, id });
  const edit = async (id: string, body: unknown, token = admin): Promise<IResult> =>
    call(editPatch, 'PATCH', `/${id}`, { token, id, body });
  const cancel = async (id: string, body: unknown, token = admin): Promise<IResult> =>
    call(cancelPost, 'POST', `/${id}/cancel`, { token, id, body });
  const remove = async (id: string, token = admin): Promise<IResult> =>
    call(deleteHandler, 'DELETE', `/${id}`, { token, id });
  const list = async (query: string, token = admin): Promise<IResult> =>
    call(listGet, 'GET', '', { token, query });

  async function makeUser(roleName: string, extraPermissions: string[] = []): Promise<[string, string]> {
    const orm = db.orm.public;
    const role = await orm.Role.where({ name: roleName }).first();
    if (!role) throw new Error(`role ${roleName} missing; run npm run seed`);
    const user = await orm.User.create({
      name: `${roleName} ${tag}`,
      email: `${roleName.toLowerCase()}-${randomUUID().slice(0, 6)}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'),
      roleId: role.id,
    });
    for (const key of extraPermissions) {
      const permission = await orm.Permission.where({ key }).first();
      if (permission) {
        await orm.UserPermissionOverride.create({
          userId: user.id, permissionId: permission.id, effect: 'granted',
        });
      }
    }
    const session = await orm.Session.create({
      userId: user.id,
      tokenHash: randomUUID(),
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const { token } = await signAccessToken({
      userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion,
    });
    return [token, user.id];
  }

  beforeAll(async () => {
    [admin, adminId] = await makeUser('Admin');
    [staffA, staffAId] = await makeUser('Staff');
    [staffB, staffBId] = await makeUser('Staff');
    [exporter] = await makeUser('Staff', ['transaction:export']);
    const orm = db.orm.public;
    const first = async <TRow>(p: Promise<TRow | null>, what: string): Promise<TRow> => {
      const row = await p;
      if (!row) throw new Error(`fixture missing: ${what}; run seed-txn-fixtures`);
      return row;
    };
    const incomeCat = await first(orm.Category.where({ name: 'Printing' }).first(), 'Printing');
    const expenseCat = await first(orm.Category.where({ name: 'Supplies' }).first(), 'Supplies');
    const sub = await first(orm.Subcategory.where({ name: 'Color Printing' }).first(), 'sub');
    const otherSub = await first(orm.Subcategory.where({ name: 'Paper' }).first(), 'Paper');
    const item = await first(orm.Item.where({ name: 'A4 Color Print' }).first(), 'item');
    const customer = await first(orm.Customer.where({ phone: '9847011111' }).first(), 'customer');
    const cash = await first(orm.PaymentMethod.where({ name: 'Cash' }).first(), 'Cash');
    const upi = await first(orm.PaymentMethod.where({ name: 'UPI' }).first(), 'UPI');

    const inactiveCat = await orm.Category.create({ name: `Inactive ${tag}`, status: 'inactive' });
    const inactiveSub = await orm.Subcategory.create({ name: `InSub ${tag}`, categoryId: incomeCat.id, status: 'inactive' });
    const inactiveItem = await orm.Item.create({
      name: `Inactive item ${tag}`, itemType: 'product', categoryId: incomeCat.id, status: 'inactive',
    });
    const otherItem = await orm.Item.create({
      name: `Other cat item ${tag}`, itemType: 'product', categoryId: expenseCat.id,
    });
    const inactiveCustomer = await orm.Customer.create({ name: `Inactive cust ${tag}`, status: 'inactive' });
    const inactivePm = await orm.PaymentMethod.create({ name: `Inactive pm ${tag}`, code: `inactive_${tag}`, status: 'inactive' });
    ids = {
      incomeCat: incomeCat.id, expenseCat: expenseCat.id, sub: sub.id, otherSub: otherSub.id,
      item: item.id, customer: customer.id, cash: cash.id, upi: upi.id,
      inactiveCat: inactiveCat.id, inactiveSub: inactiveSub.id, inactiveItem: inactiveItem.id,
      inactiveCustomer: inactiveCustomer.id, inactivePm: inactivePm.id, otherItem: otherItem.id,
    };
  });

  // ---------------------------------------------------------------- auth ---------------------
  describe('authentication & permissions', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const unauth = await call(listGet, 'GET', '', {});
      expect(unauth.status).toBe(401);
      expect(unauth.json.success).toBe(false);
      expect(unauth.json.meta.requestId).toMatch(/^req_/);
    });

    it('rejects a user without the required permission with 403', async () => {
      const r = await call(editPatch, 'PATCH', `/${randomUUID()}`, { token: staffA, id: randomUUID(), body: { version: 1 } });
      expect(r.status).toBe(403);
      expect(r.json.error.code).toBe('PERMISSION_DENIED');
    });
  });

  // ---------------------------------------------------------------- TXN-02 -------------------
  describe('TXN-02 create', () => {
    it('creates an income with server-computed totals, reference, unit cost and attribution', async () => {
      const r = await createIncome({ discountAmount: '50.00' }, staffA);
      expect(r.status).toBe(201);
      const d = r.json.data;
      expect(d.referenceNo).toMatch(/^INC-\d{4}-\d{6}$/);
      expect(d.subtotal).toBe('450.00');
      expect(d.discountAmount).toBe('50.00');
      expect(d.total).toBe('400.00');
      expect(d.quantity).toBe('30');
      expect(d.recordedBy.id).toBe(staffAId);
      expect(d.status).toBe('completed');
      expect(d.version).toBe(1);
      expect(r.headers.get('location')).toBe(`/api/transactions/${d.id}`);
      const row = await db.orm.public.Transaction.where({ id: d.id }).first();
      expect(row?.unitCost).toBe('6.00');
    });

    it('ignores a client-sent total/recordedBy by rejecting unknown fields', async () => {
      const r = await createIncome({ total: '1.00' });
      expect(r.status).toBe(422);
      expect(r.json.error.details.some((x: { field: string }) => x.field === 'total')).toBe(true);
      const r2 = await createIncome({ recordedBy: staffBId });
      expect(r2.status).toBe(422);
    });

    it('uses half-up rounding for fractional quantity', async () => {
      const r = await createIncome({ quantity: '2.5', unitPrice: '0.05', itemId: null, subcategoryId: null });
      expect(r.status).toBe(201);
      expect(r.json.data.subtotal).toBe('0.13');
      expect(r.json.data.quantity).toBe('2.5');
    });

    it('creates an expense', async () => {
      const r = await createExpense();
      expect(r.status).toBe(201);
      expect(r.json.data.referenceNo).toMatch(/^EXP-\d{4}-\d{6}$/);
      expect(r.json.data.total).toBe('3200.00');
      expect(r.json.data.quantity).toBe('1');
      expect(r.json.data.unitPrice).toBe('3200.00');
      expect(r.json.data.discountAmount).toBe('0.00');
      expect(r.json.data.payeeName).toBe('Kerala Paper Traders');
    });

    it('creates an expense without a category or subcategory', async () => {
      const r = await createExpense({ categoryId: undefined, subcategoryId: undefined });
      expect(r.status).toBe(201);
      expect(r.json.data.category).toBeNull();
      expect(r.json.data.subcategory).toBeNull();
    });

    it('rejects a subcategory on an expense that has no category', async () => {
      const r = await createExpense({ categoryId: undefined, subcategoryId: ids.sub });
      expect(r.status).toBe(422);
    });

    it('gates expenses by expense:* permissions, not transaction:*', async () => {
      // Staff holds expense:create and expense:view_own, but neither expense:delete nor expense:cancel_*.
      const mine = (await createExpense({}, staffA)).json.data;
      expect((await detail(mine.id, staffA)).status).toBe(200);
      expect((await remove(mine.id, staffA)).status).toBe(403);
      expect((await cancel(mine.id, { reason: 'mistake', version: 1 }, staffA)).status).toBe(403);
      const theirs = (await createExpense({}, staffB)).json.data;
      expect((await detail(theirs.id, staffA)).status).toBe(404);
    });

    it('rejects type refund with USE_REFUND_ENDPOINT', async () => {
      const r = await call(createPost, 'POST', '', { token: admin, key: newKey(), body: { type: 'refund' } });
      expect(r.status).toBe(422);
      expect(r.json.error.code).toBe('USE_REFUND_ENDPOINT');
    });

    it.each([
      ['inactive category', { categoryId: 'inactiveCat' }, 'REFERENCE_INACTIVE'],
      ['inactive subcategory', { subcategoryId: 'inactiveSub', itemId: null }, 'REFERENCE_INACTIVE'],
      ['subcategory of another category', { subcategoryId: 'otherSub', itemId: null }, 'SUBCATEGORY_NOT_IN_CATEGORY'],
      ['inactive item', { itemId: 'inactiveItem', subcategoryId: null }, 'REFERENCE_INACTIVE'],
      ['item category mismatch', { itemId: 'otherItem', subcategoryId: null }, 'VALIDATION_FAILED'],
      ['inactive customer', { customerId: 'inactiveCustomer' }, 'REFERENCE_INACTIVE'],
      ['inactive payment method', { paymentMethodId: 'inactivePm' }, 'REFERENCE_INACTIVE'],
    ])('rejects %s', async (_name, over, code) => {
      const resolved = Object.fromEntries(
        Object.entries(over).map(([k, v]) => [k, typeof v === 'string' ? ids[v as keyof typeof ids] : v]),
      );
      const r = await createIncome(resolved);
      expect(r.status).toBe(422);
      expect(r.json.error.code).toBe(code);
    });

    it.each([
      ['future occurredAt', { occurredAt: new Date(Date.now() + 3600_000).toISOString() }, 'occurredAt', 'IN_FUTURE'],
      ['zero quantity', { quantity: '0' }, 'quantity', 'MUST_BE_POSITIVE'],
      ['negative quantity', { quantity: '-1' }, 'quantity', 'INVALID_FORMAT'],
      ['invalid decimal', { unitPrice: 'abc' }, 'unitPrice', 'INVALID_FORMAT'],
      ['too many money decimals', { unitPrice: '1.234' }, 'unitPrice', 'INVALID_FORMAT'],
      ['too many quantity decimals', { quantity: '1.2345' }, 'quantity', 'INVALID_FORMAT'],
      ['numeric (non-string) money', { unitPrice: 15 }, 'unitPrice', 'INVALID_FORMAT'],
      ['discount above subtotal', { discountAmount: '450.01' }, 'discountAmount', 'OUT_OF_RANGE'],
      ['missing payment method', { paymentMethodId: undefined }, 'paymentMethodId', 'REQUIRED'],
      ['long remarks', { remarks: 'x'.repeat(2001) }, 'remarks', 'TOO_LONG'],
    ])('validates %s', async (_name, over, field, code) => {
      const r = await createIncome(over);
      expect(r.status).toBe(422);
      expect(r.json.error.code).toBe('VALIDATION_FAILED');
      const detail = r.json.error.details.find((x: { field: string }) => x.field === field);
      expect(detail?.code).toBe(code);
    });

    it.each([['itemId'], ['customerId'], ['discountAmount']])('rejects %s on an expense', async field => {
      const value = field === 'discountAmount' ? '1.00' : ids.item;
      const r = await createExpense({ [field]: value });
      expect(r.status).toBe(422);
      expect(r.json.error.details.some((x: { field: string; code: string }) => x.field === field && x.code === 'NOT_ALLOWED')).toBe(true);
    });

    it('requires an Idempotency-Key (UUID v4)', async () => {
      const none = await call(createPost, 'POST', '', { token: admin, body: incomeBody() });
      expect(none.status).toBe(400);
      expect(none.json.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      const bad = await call(createPost, 'POST', '', { token: admin, key: 'not-a-uuid', body: incomeBody() });
      expect(bad.status).toBe(400);
    });

    it('replays the original response for the same key and body, and rejects a different body', async () => {
      const key = newKey();
      const first = await call(createPost, 'POST', '', { token: admin, key, body: incomeBody() });
      const again = await call(createPost, 'POST', '', { token: admin, key, body: incomeBody() });
      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(again.json.data.id).toBe(first.json.data.id);
      expect(again.headers.get('idempotent-replayed')).toBe('true');
      const different = await call(createPost, 'POST', '', { token: admin, key, body: incomeBody({ quantity: '31' }) });
      expect(different.status).toBe(409);
      expect(different.json.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      const count = await db.orm.public.Transaction.where({ id: first.json.data.id }).aggregate(a => ({ n: a.count() }));
      expect(count.n).toBe(1);
    });

    it('creates exactly one record for concurrent submissions of the same key', async () => {
      const key = newKey();
      const body = incomeBody({ remarks: `concurrent-${tag}` });
      const results = await Promise.all(
        Array.from({ length: 5 }, () => call(createPost, 'POST', '', { token: admin, key, body })),
      );
      expect(results.every(r => r.status === 201)).toBe(true);
      expect(new Set(results.map(r => r.json.data.id)).size).toBe(1);
    });

    it('generates unique, gap-free references under concurrency', async () => {
      const results = await Promise.all(Array.from({ length: 12 }, () => createExpense({ amount: '1.00' })));
      expect(results.every(r => r.status === 201)).toBe(true);
      const refs = results.map(r => r.json.data.referenceNo as string);
      expect(new Set(refs).size).toBe(12);
      const numbers = refs.map(x => Number(x.split('-')[2])).sort((a, b) => a - b);
      expect(numbers[numbers.length - 1]! - numbers[0]!).toBe(11);
    });

    it('writes an audit record in the same transaction', async () => {
      const r = await createIncome();
      const logs = await db.orm.public.AuditLog.where({ entityId: r.json.data.id }).all();
      expect(logs.map(l => l.action)).toEqual(['transaction.created']);
      expect(logs[0]?.userId).toBe(adminId);
      expect(logs[0]?.entityLabel).toBe(r.json.data.referenceNo);
      expect(logs[0]?.requestId).toBe(r.json.meta.requestId);
    });
  });

  // ---------------------------------------------------------------- TXN-06 -------------------
  describe('TXN-06 refunds', () => {
    it('supports partial then full refunds, with status and refundable amounts', async () => {
      const inc = (await createIncome()).json.data; // total 450.00
      const r1 = await refund(inc.id, { amount: '150.00' });
      expect(r1.status).toBe(201);
      expect(r1.json.data.refund.referenceNo).toMatch(/^RFD-\d{4}-\d{6}$/);
      expect(r1.json.data.refund.type).toBe('refund');
      expect(r1.json.data.refund.originalTransaction.id).toBe(inc.id);
      expect(r1.json.data.refund.reason).toBe('smudged prints');
      expect(r1.json.data.refund.refunds).toEqual([]);
      expect(r1.json.data.refund.category.id).toBe(ids.incomeCat);
      expect(r1.json.data.refund.customer.id).toBe(ids.customer);
      expect(r1.json.data.original.status).toBe('partially_refunded');
      expect(r1.json.data.original.refundSummary).toEqual({ refundedAmount: '150.00', refundableAmount: '300.00' });

      const r2 = await refund(inc.id, { amount: '100.00' });
      expect(r2.json.data.original.refundSummary).toEqual({ refundedAmount: '250.00', refundableAmount: '200.00' });
      const r3 = await refund(inc.id, { amount: '200.00' });
      expect(r3.status).toBe(201);
      expect(r3.json.data.original.status).toBe('refunded');
      expect(r3.json.data.original.refundSummary.refundableAmount).toBe('0.00');

      const d = (await detail(inc.id)).json.data;
      expect(d.refunds).toHaveLength(3);
      expect(d.allowedActions).not.toContain('refund');
      expect(d.allowedActions).toContain('cancel_blocked_by_refunds');
    });

    it('rejects refunds above the remaining amount', async () => {
      const inc = (await createIncome()).json.data;
      await refund(inc.id, { amount: '400.00' });
      const r = await refund(inc.id, { amount: '50.01' });
      expect(r.status).toBe(422);
      expect(r.json.error.code).toBe('REFUND_EXCEEDS_REFUNDABLE');
    });

    it('rejects refunds against an expense, a refund, and a cancelled income', async () => {
      const exp = (await createExpense()).json.data;
      expect((await refund(exp.id)).json.error.code).toBe('REFUND_ORIGINAL_NOT_INCOME');
      const inc = (await createIncome()).json.data;
      const rf = (await refund(inc.id)).json.data.refund;
      expect((await refund(rf.id)).json.error.code).toBe('REFUND_ORIGINAL_NOT_INCOME');
      const inc2 = (await createIncome()).json.data;
      await cancel(inc2.id, { reason: 'mistake entry', version: 1 });
      const r = await refund(inc2.id);
      expect(r.status).toBe(409);
      expect(r.json.error.code).toBe('REFUND_ORIGINAL_CANCELLED');
    });

    it.each([
      ['zero amount', { amount: '0.00' }, 'MUST_BE_POSITIVE'],
      ['negative amount', { amount: '-5.00' }, 'INVALID_FORMAT'],
      ['missing reason', { reason: undefined }, 'REQUIRED'],
      ['short reason', { reason: 'ab' }, 'TOO_SHORT'],
    ])('validates %s', async (_name, over, code) => {
      const inc = (await createIncome()).json.data;
      const r = await refund(inc.id, over);
      expect(r.status).toBe(422);
      expect(r.json.error.details.some((x: { code: string }) => x.code === code)).toBe(true);
    });

    it('rejects an inactive payment method and a date before the original', async () => {
      const inc = (await createIncome()).json.data;
      const pm = await refund(inc.id, { paymentMethodId: ids.inactivePm });
      expect(pm.json.error.code).toBe('REFERENCE_INACTIVE');
      const before = await refund(inc.id, { occurredAt: new Date(Date.now() - 86400_000).toISOString() });
      expect(before.status).toBe(422);
      expect(before.json.error.details[0].field).toBe('occurredAt');
    });

    it('requires and honours the idempotency key', async () => {
      const inc = (await createIncome()).json.data;
      const noKey = await call(refundPost, 'POST', `/${inc.id}/refunds`, {
        token: admin, id: inc.id, body: { amount: '10.00', reason: 'nope', paymentMethodId: ids.cash },
      });
      expect(noKey.json.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      const key = newKey();
      const body = { amount: '10.00', reason: 'same key', paymentMethodId: ids.cash };
      const a = await call(refundPost, 'POST', `/${inc.id}/refunds`, { token: admin, id: inc.id, key, body });
      const b = await call(refundPost, 'POST', `/${inc.id}/refunds`, { token: admin, id: inc.id, key, body });
      expect(b.json.data.refund.id).toBe(a.json.data.refund.id);
      const c = await call(refundPost, 'POST', `/${inc.id}/refunds`, {
        token: admin, id: inc.id, key, body: { ...body, amount: '11.00' },
      });
      expect(c.json.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect((await detail(inc.id)).json.data.refundSummary.refundedAmount).toBe('10.00');
    });

    it('never lets concurrent refunds exceed the original total', async () => {
      const inc = (await createIncome()).json.data; // 450.00
      const results = await Promise.all(
        Array.from({ length: 8 }, () => refund(inc.id, { amount: '100.00' })),
      );
      const ok = results.filter(r => r.status === 201).length;
      const rejected = results.filter(r => r.status === 422);
      expect(ok).toBe(4); // 4 x 100 = 400; the 5th would reach 500 > 450
      expect(rejected.every(r => r.json.error.code === 'REFUND_EXCEEDS_REFUNDABLE')).toBe(true);
      const d = (await detail(inc.id)).json.data;
      expect(d.refundSummary).toEqual({ refundedAmount: '400.00', refundableAmount: '50.00' });
      const row = await db.orm.public.Transaction.where({ id: inc.id }).first();
      expect(row?.refundedAmount).toBe('400.00');
    });

    it('scopes refunds: a view_own user cannot refund another user\'s income (404)', async () => {
      const inc = (await createIncome({}, staffA)).json.data;
      const r = await refund(inc.id, {}, staffB);
      expect(r.status).toBe(404);
      const own = await refund(inc.id, {}, staffA);
      expect(own.status).toBe(201);
    });
  });

  // ---------------------------------------------------------------- TXN-03 -------------------
  describe('TXN-03 detail', () => {
    it('returns income, expense and refund details with allowedActions', async () => {
      const inc = (await createIncome()).json.data;
      const d = (await detail(inc.id)).json.data;
      expect(d.category).toMatchObject({ id: ids.incomeCat, name: 'Printing', status: 'active' });
      expect(d.item).toMatchObject({ name: 'A4 Color Print', itemType: 'service', status: 'active' });
      expect(d.customer).toMatchObject({ name: 'Anu Joseph' });
      expect(d.paymentMethod.name).toBe('Cash');
      expect(d.refundSummary).toEqual({ refundedAmount: '0.00', refundableAmount: '450.00' });
      expect(d.allowedActions).toEqual(['edit', 'cancel', 'refund']);
      expect(d.cancellation).toBeNull();
      expect(d.originalTransaction).toBeNull();
      expect(d.createdAt).toMatch(/Z$/);
      expect(d.occurredAt).toMatch(/\+05:30$/);
      expect(JSON.stringify(d)).not.toMatch(/password|hash/i);

      const exp = (await createExpense()).json.data;
      const ed = (await detail(exp.id)).json.data;
      expect(ed.refundSummary).toBeNull();
      expect(ed.allowedActions).toEqual(['edit', 'cancel']);
    });

    it('filters allowedActions by the caller\'s permissions', async () => {
      const inc = (await createIncome({}, staffA)).json.data;
      const d = (await detail(inc.id, staffA)).json.data;
      expect(d.allowedActions).toEqual(['refund']);
    });

    it('shows cancellation details and no actions once cancelled', async () => {
      const inc = (await createIncome()).json.data;
      await cancel(inc.id, { reason: 'Entered twice', version: 1 });
      const d = (await detail(inc.id)).json.data;
      expect(d.status).toBe('cancelled');
      expect(d.allowedActions).toEqual([]);
      expect(d.cancellation).toMatchObject({ reason: 'Entered twice', cancelledBy: { id: adminId } });
      expect(d.cancellation.cancelledAt).toMatch(/Z$/);
    });

    it('returns 404 for another user\'s transaction under view_own, an unknown id and an invalid id', async () => {
      const inc = (await createIncome({}, staffA)).json.data;
      expect((await detail(inc.id, staffB)).status).toBe(404);
      expect((await detail(inc.id, staffA)).status).toBe(200);
      expect((await detail(randomUUID())).status).toBe(404);
      expect((await detail('not-a-uuid')).status).toBe(404);
      expect((await detail(inc.id, admin)).status).toBe(200);
    });
  });

  // ---------------------------------------------------------------- TXN-01 -------------------
  describe('TXN-01 list', () => {
    const search = `lst-${randomUUID().slice(0, 6)}`;
    let incA = '';
    let expB = '';
    beforeAll(async () => {
      incA = (await createIncome({ remarks: `${search} alpha`, quantity: '7', unitPrice: '11.11' }, staffA)).json.data.id;
      expB = (await createExpense({ remarks: `${search} beta`, amount: '777.77', paymentMethodId: ids.upi }, staffB)).json.data.id;
    });

    it('admin lists everything with all-scope meta and pagination', async () => {
      const r = await list(`?search=${search}`);
      expect(r.status).toBe(200);
      expect(r.json.meta).toMatchObject({ scope: 'all', page: 1, limit: 20, total: 2, totalPages: 1, hasNextPage: false, sortBy: 'occurredAt', sortOrder: 'desc' });
      expect(r.json.data.map((x: { id: string }) => x.id).sort()).toEqual([incA, expB].sort());
      const item = r.json.data[0];
      expect(Object.keys(item).sort()).toEqual(
        ['category', 'customer', 'id', 'item', 'occurredAt', 'payeeName', 'paymentMethod', 'recordedBy', 'referenceNo', 'status', 'subcategory', 'total', 'type'].sort(),
      );
    });

    it('forces own scope for staff and ignores recordedById', async () => {
      const r = await list(`?search=${search}&recordedById=${staffBId}`, staffA);
      expect(r.json.meta.scope).toBe('own');
      expect(r.json.data.map((x: { id: string }) => x.id)).toEqual([incA]);
      expect(r.json.meta.appliedFilters.recordedById).toEqual([staffAId]);
      const other = await list(`?search=${search}`, staffB);
      expect(other.json.data.map((x: { id: string }) => x.id)).toEqual([expB]);
    });

    it('lets view_all callers filter by staff', async () => {
      const r = await list(`?search=${search}&recordedById=${staffBId}`);
      expect(r.json.data.map((x: { id: string }) => x.id)).toEqual([expB]);
    });

    it('searches by reference, customer name, phone, item, payee, remarks and numeric amount', async () => {
      const ref = (await detail(incA)).json.data.referenceNo as string;
      expect((await list(`?search=${ref}`)).json.data.map((x: { id: string }) => x.id)).toEqual([incA]);
      expect((await list(`?search=Anu Joseph&type=income`)).json.meta.total).toBeGreaterThan(0);
      expect((await list(`?search=9847011111&type=income`)).json.meta.total).toBeGreaterThan(0);
      expect((await list(`?search=A4 Color&type=income`)).json.meta.total).toBeGreaterThan(0);
      expect((await list(`?search=Kerala Paper&type=expense`)).json.meta.total).toBeGreaterThan(0);
      expect((await list(`?search=${search} beta`)).json.data.map((x: { id: string }) => x.id)).toEqual([expB]);
      expect((await list(`?search=777.77`)).json.data.map((x: { id: string }) => x.id)).toContain(expB);
      expect((await list(`?search=${search}%25`)).json.meta.total).toBe(0);
    });

    it('filters by type, status, category, payment method and refundable', async () => {
      expect((await list(`?search=${search}&type=expense`)).json.meta.total).toBe(1);
      expect((await list(`?search=${search}&type=income,expense`)).json.meta.total).toBe(2);
      expect((await list(`?search=${search}&status=cancelled`)).json.meta.total).toBe(0);
      expect((await list(`?search=${search}&categoryId=${ids.expenseCat}`)).json.data[0].id).toBe(expB);
      expect((await list(`?search=${search}&paymentMethodId=${ids.upi}`)).json.data[0].id).toBe(expB);
      const refundable = await list(`?search=${search}&refundable=true`);
      expect(refundable.json.data.map((x: { id: string }) => x.id)).toEqual([incA]);
    });

    it('hides draft by default and fully-refunded/cancelled incomes from refundable=true', async () => {
      const fullTag = `full-${randomUUID().slice(0, 6)}`;
      const inc = (await createIncome({ remarks: fullTag })).json.data;
      await refund(inc.id, { amount: '450.00' });
      const r = await list(`?search=${fullTag}&refundable=true`);
      expect(r.json.meta.total).toBe(0);
      const all = await list(`?search=${fullTag}&type=income,refund`);
      expect(all.json.meta.total).toBe(1);
      const refunded = await list(`?search=${fullTag}&status=refunded`);
      expect(refunded.json.meta.total).toBe(1);
    });

    it('applies date presets (business timezone) and custom ranges', async () => {
      expect((await list(`?search=${search}&datePreset=today`)).json.meta.total).toBe(2);
      expect((await list(`?search=${search}&datePreset=yesterday`)).json.meta.total).toBe(0);
      const today = (await list(`?search=${search}&datePreset=today`)).json.meta.appliedFilters;
      expect(today.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect((await list(`?search=${search}&dateFrom=${today.dateFrom}&dateTo=${today.dateTo}`)).json.meta.total).toBe(2);
      expect((await list(`?search=${search}&dateFrom=2000-01-01&dateTo=2000-01-02`)).json.meta.total).toBe(0);
      for (const preset of ['this_week', 'last_week', 'last_7_days', 'this_month', 'last_month', 'last_30_days', 'this_year', 'last_year']) {
        expect((await list(`?datePreset=${preset}&limit=1`)).status).toBe(200);
      }
    });

    it('paginates and sorts', async () => {
      const p1 = await list(`?search=${search}&limit=1&page=1&sortBy=total&sortOrder=asc`);
      const p2 = await list(`?search=${search}&limit=1&page=2&sortBy=total&sortOrder=asc`);
      expect(p1.json.meta).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2, hasNextPage: true });
      expect(p1.json.data[0].id).toBe(incA); // 77.77 < 777.77
      expect(p2.json.data[0].id).toBe(expB);
      expect(p2.json.meta.hasNextPage).toBe(false);
      const desc = await list(`?search=${search}&sortBy=total&sortOrder=desc`);
      expect(desc.json.data[0].id).toBe(expB);
      const byRef = await list(`?search=${search}&sortBy=referenceNo&sortOrder=asc`);
      expect(byRef.status).toBe(200);
    });

    it.each([
      ['limit=0'], ['limit=101'], ['page=0'], ['page=abc'], ['sortBy=password'], ['sortOrder=up'],
      ['type=bogus'], ['status=bogus'], ['datePreset=someday'], ['dateFrom=yesterday'], ['categoryId=nope'],
      ['search=a'], ['datePreset=today&dateFrom=2026-01-01'], ['dateFrom=2026-02-01&dateTo=2026-01-01'], ['refundable=maybe'],
    ])('rejects invalid query %s with 400', async query => {
      const r = await list(`?${query}`);
      expect(r.status).toBe(400);
      expect(r.json.error.code).toBe('BAD_REQUEST');
    });

    it('ignores unknown query parameters', async () => {
      expect((await list('?limit=1&somethingElse=1')).status).toBe(200);
    });
  });

  // ---------------------------------------------------------------- TXN-04 -------------------
  describe('TXN-04 edit', () => {
    it('edits an income, recalculates totals, increments version and audits field diffs', async () => {
      const inc = (await createIncome()).json.data;
      const r = await edit(inc.id, { version: 1, quantity: '25', unitPrice: '15.00', remarks: 'Corrected count', editReason: 'Customer took 25, not 30' });
      expect(r.status).toBe(200);
      const d = r.json.data;
      expect(d.version).toBe(2);
      expect(d.quantity).toBe('25');
      expect(d.subtotal).toBe('375.00');
      expect(d.total).toBe('375.00');
      expect(d.updatedBy.id).toBe(adminId);
      expect(d.editCount).toBe(1);
      const logs = await db.orm.public.AuditLog.where({ entityId: inc.id, action: 'transaction.updated' }).all();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.reason).toBe('Customer took 25, not 30');
      expect(logs[0]?.changes).toMatchObject({
        quantity: { old: '30', new: '25' },
        total: { old: '450.00', new: '375.00' },
        remarks: { new: 'Corrected count' },
      });
    });

    it('edits an expense (amount drives every money column) and a refund', async () => {
      const exp = (await createExpense()).json.data;
      const r = await edit(exp.id, { version: 1, amount: '100.50', payeeName: 'New Payee' });
      expect(r.json.data).toMatchObject({ total: '100.50', unitPrice: '100.50', subtotal: '100.50', payeeName: 'New Payee', version: 2 });
      const inc = (await createIncome()).json.data;
      const rf = (await refund(inc.id)).json.data.refund;
      const e = await edit(rf.id, { version: 1, reason: 'Wrong item delivered', remarks: 'note', paymentMethodId: ids.upi });
      expect(e.status).toBe(200);
      expect(e.json.data).toMatchObject({ reason: 'Wrong item delivered', remarks: 'note', version: 2, total: '150.00' });
      expect(e.json.data.paymentMethod.id).toBe(ids.upi);
    });

    it('rejects stale versions and edits to cancelled transactions', async () => {
      const inc = (await createIncome()).json.data;
      await edit(inc.id, { version: 1, remarks: 'first' });
      const stale = await edit(inc.id, { version: 1, remarks: 'stale' });
      expect(stale.status).toBe(409);
      expect(stale.json.error.code).toBe('TRANSACTION_VERSION_CONFLICT');
      await cancel(inc.id, { reason: 'cancel me', version: 2 });
      const ro = await edit(inc.id, { version: 3, remarks: 'x' });
      expect(ro.status).toBe(409);
      expect(ro.json.error.code).toBe('TRANSACTION_CANCELLED');
    });

    it('rejects immutable and not-applicable fields, and a missing version', async () => {
      const inc = (await createIncome()).json.data;
      for (const field of ['type', 'referenceNo', 'recordedBy', 'originalTransactionId', 'status']) {
        const r = await edit(inc.id, { version: 1, [field]: 'x' });
        expect(r.status).toBe(422);
        expect(r.json.error.details.some((x: { field: string }) => x.field === field)).toBe(true);
      }
      const amountOnIncome = await edit(inc.id, { version: 1, amount: '5.00' });
      expect(amountOnIncome.status).toBe(422);
      expect(amountOnIncome.json.error.details[0].code).toBe('NOT_ALLOWED');
      const noVersion = await edit(inc.id, { remarks: 'x' });
      expect(noVersion.json.error.details.some((x: { field: string; code: string }) => x.field === 'version' && x.code === 'REQUIRED')).toBe(true);
    });

    it('rejects a total below the refunded amount', async () => {
      const inc = (await createIncome()).json.data;
      await refund(inc.id, { amount: '300.00' });
      const r = await edit(inc.id, { version: 1, quantity: '10' }); // total 150 < 300
      expect(r.status).toBe(422);
      expect(r.json.error.code).toBe('TOTAL_BELOW_REFUNDED');
      const ok = await edit(inc.id, { version: 1, quantity: '20' }); // total 300 == refunded
      expect(ok.status).toBe(200);
      expect(ok.json.data.status).toBe('refunded');
    });

    it('revalidates changed master-data references only', async () => {
      const inc = (await createIncome()).json.data;
      expect((await edit(inc.id, { version: 1, paymentMethodId: ids.inactivePm })).json.error.code).toBe('REFERENCE_INACTIVE');
      expect((await edit(inc.id, { version: 1, customerId: ids.inactiveCustomer })).json.error.code).toBe('REFERENCE_INACTIVE');
      expect((await edit(inc.id, { version: 1, discountAmount: '9999.00' })).json.error.code).toBe('VALIDATION_FAILED');
      expect((await edit(inc.id, { version: 1, customerId: randomUUID() })).status).toBe(422);
      // clearing optional references is allowed; unit cost snapshot cleared with the item
      const cleared = await edit(inc.id, { version: 1, itemId: null, customerId: null });
      expect(cleared.status).toBe(200);
      expect((await db.orm.public.Transaction.where({ id: inc.id }).first())?.unitCost).toBeNull();
    });

    it('treats a no-op edit as unchanged (no version bump)', async () => {
      const inc = (await createIncome()).json.data;
      const r = await edit(inc.id, { version: 1, quantity: '30' });
      expect(r.status).toBe(200);
      expect(r.json.data.version).toBe(1);
    });

    it('does not let two concurrent edits silently overwrite each other', async () => {
      const inc = (await createIncome()).json.data;
      const results = await Promise.all(
        Array.from({ length: 6 }, (_v, i) => edit(inc.id, { version: 1, remarks: `writer-${i}` })),
      );
      expect(results.filter(r => r.status === 200)).toHaveLength(1);
      expect(results.filter(r => r.status === 409)).toHaveLength(5);
      expect((await detail(inc.id)).json.data.version).toBe(2);
    });
  });

  // ---------------------------------------------------------------- TXN-05 -------------------
  describe('TXN-05 cancel', () => {
    it('cancels an income and an expense without deleting them', async () => {
      const inc = (await createIncome()).json.data;
      const r = await cancel(inc.id, { reason: 'Entered twice by mistake', version: 1 });
      expect(r.status).toBe(200);
      expect(r.json.data).toMatchObject({ status: 'cancelled', version: 2 });
      const row = await db.orm.public.Transaction.where({ id: inc.id }).first();
      expect(row?.status).toBe('cancelled');
      expect(row?.cancelledReason).toBe('Entered twice by mistake');
      expect(row?.cancelledById).toBe(adminId);
      expect(row?.cancelledAt).toBeInstanceOf(Date);
      const logs = await db.orm.public.AuditLog.where({ entityId: inc.id, action: 'transaction.cancelled' }).all();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.reason).toBe('Entered twice by mistake');
      const exp = (await createExpense()).json.data;
      expect((await cancel(exp.id, { reason: 'dup expense', version: 1 })).status).toBe(200);
    });

    it('validates reason and version, and rejects stale/already cancelled', async () => {
      const inc = (await createIncome()).json.data;
      expect((await cancel(inc.id, { version: 1 })).json.error.details[0]).toMatchObject({ field: 'reason', code: 'REQUIRED' });
      expect((await cancel(inc.id, { reason: 'ab', version: 1 })).json.error.details[0].code).toBe('TOO_SHORT');
      expect((await cancel(inc.id, { reason: 'x'.repeat(2001), version: 1 })).json.error.details[0].code).toBe('TOO_LONG');
      expect((await cancel(inc.id, { reason: 'valid reason' })).json.error.details[0]).toMatchObject({ field: 'version', code: 'REQUIRED' });
      const stale = await cancel(inc.id, { reason: 'valid reason', version: 9 });
      expect(stale.status).toBe(409);
      expect(stale.json.error.code).toBe('TRANSACTION_VERSION_CONFLICT');
      await cancel(inc.id, { reason: 'valid reason', version: 1 });
      const twice = await cancel(inc.id, { reason: 'valid reason', version: 2 });
      expect(twice.status).toBe(409);
      expect(twice.json.error.code).toBe('TRANSACTION_ALREADY_CANCELLED');
      expect((await cancel(randomUUID(), { reason: 'valid reason', version: 1 })).status).toBe(404);
    });

    it('blocks cancelling an income with active refunds; cancelling a refund recalculates the original', async () => {
      const inc = (await createIncome()).json.data; // 450
      const r1 = (await refund(inc.id, { amount: '200.00' })).json.data.refund;
      const r2 = (await refund(inc.id, { amount: '250.00' })).json.data.refund;
      expect((await detail(inc.id)).json.data.status).toBe('refunded');
      const blocked = await cancel(inc.id, { reason: 'blocked cancel', version: 1 });
      expect(blocked.status).toBe(409);
      expect(blocked.json.error.code).toBe('TRANSACTION_HAS_ACTIVE_REFUNDS');

      const c = await cancel(r2.id, { reason: 'refund was wrong', version: 1 });
      expect(c.status).toBe(200);
      let d = (await detail(inc.id)).json.data;
      expect(d.status).toBe('partially_refunded');
      expect(d.refundSummary).toEqual({ refundedAmount: '200.00', refundableAmount: '250.00' });
      expect(d.refunds.find((x: { id: string }) => x.id === r2.id).status).toBe('cancelled');
      expect(d.allowedActions).toContain('refund');

      await cancel(r1.id, { reason: 'also wrong', version: 1 });
      d = (await detail(inc.id)).json.data;
      expect(d.status).toBe('completed');
      expect(d.refundSummary.refundedAmount).toBe('0.00');
      expect(d.allowedActions).toContain('cancel');
      const logs = await db.orm.public.AuditLog.where({ entityId: r1.id, action: 'refund.cancelled' }).all();
      expect(logs).toHaveLength(1);
      expect((await cancel(inc.id, { reason: 'now allowed', version: 1 })).status).toBe(200);
    });
  });

  // ---------------------------------------------------------------- TXN-07 -------------------
  describe('TXN-07 export', () => {
    const tagged = `exp-${randomUUID().slice(0, 6)}`;
    beforeAll(async () => {
      await createIncome({ remarks: `=cmd() ${tagged}` }, staffA);
      await createExpense({ remarks: `${tagged} b, "quoted"` }, staffB);
    });
    const exportCall = (query: string, token = admin): Promise<IResult> =>
      call(exportGet, 'GET', '/export', { token, query });

    it('exports CSV with filters, safe filename, escaping and formula-injection guard', async () => {
      const r = await exportCall(`?format=csv&search=${tagged}&dateFrom=2026-01-01&dateTo=2099-12-31`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toContain('text/csv');
      expect(r.headers.get('content-disposition')).toBe('attachment; filename="gledflow-transactions-2026-01-01_2099-12-31.csv"');
      const text = await r.res.text();
      const lines = text.replace(/^﻿/, '').trim().split('\r\n');
      expect(lines[0]).toContain('Reference No');
      expect(lines).toHaveLength(3);
      expect(text).toContain(`'=cmd() ${tagged}`);
      expect(text).toContain('"');
    });

    it('exports XLSX', async () => {
      const r = await exportCall(`?format=xlsx&search=${tagged}`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toContain('spreadsheetml');
      expect(r.headers.get('content-disposition')).toMatch(/gledflow-transactions-\d{4}-\d{2}-\d{2}\.xlsx/);
      const bytes = new Uint8Array(await r.res.arrayBuffer());
      expect(String.fromCharCode(bytes[0]!, bytes[1]!)).toBe('PK');
    });

    it('applies own scope to exports and requires the export permission', async () => {
      const own = await exportCall(`?format=csv&search=${tagged}`, exporter);
      expect(own.status).toBe(200);
      expect(own.headers.get('x-export-row-count')).toBe('0'); // exporter recorded none of them
      const denied = await exportCall(`?format=csv&search=${tagged}`, staffA);
      expect(denied.status).toBe(403);
      const all = await exportCall(`?format=csv&search=${tagged}`);
      expect(all.headers.get('x-export-row-count')).toBe('2');
    });

    it('validates format and rejects exports above the row ceiling', async () => {
      expect((await exportCall('?format=pdf')).status).toBe(400);
      expect((await exportCall('')).status).toBe(400);
      const previous = process.env['TRANSACTION_EXPORT_MAX_ROWS'];
      process.env['TRANSACTION_EXPORT_MAX_ROWS'] = '1';
      try {
        const r = await exportCall(`?format=csv&search=${tagged}`);
        expect(r.status).toBe(422);
        expect(r.json.error.code).toBe('EXPORT_TOO_LARGE');
      } finally {
        if (previous === undefined) delete process.env['TRANSACTION_EXPORT_MAX_ROWS'];
        else process.env['TRANSACTION_EXPORT_MAX_ROWS'] = previous;
      }
    });

    it('writes every export to the audit log', async () => {
      await exportCall(`?format=csv&search=${tagged}`);
      const logs = await db.orm.public.AuditLog.where({ action: 'transaction.exported', userId: adminId }).all();
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.some(l => (l.metadata as { format?: string } | null)?.format === 'csv')).toBe(true);
    });
  });

  describe('Delete (admin only)', () => {
    it('is refused without transaction:delete', async () => {
      const inc = (await createIncome()).json.data;
      const res = await remove(inc.id, staffA);
      expect(res.status).toBe(403);
      expect((await detail(inc.id)).status).toBe(200);
    });

    it('deletes a transaction and audits it', async () => {
      const inc = (await createIncome()).json.data;
      const res = await remove(inc.id);
      expect(res.status).toBe(200);
      expect(res.json.data).toMatchObject({ id: inc.id });
      expect((await detail(inc.id)).status).toBe(404);
      const logs = await db.orm.public.AuditLog.where({ entityId: inc.id, action: 'transaction.deleted' }).all();
      expect(logs).toHaveLength(1);
      expect((await remove(inc.id)).status).toBe(404);
    });

    it('refuses an income that still has refunds, then recomputes the original after a refund is deleted', async () => {
      const inc = (await createIncome()).json.data;
      const r1 = (await refund(inc.id, { amount: '150.00' })).json.data;
      const blocked = await remove(inc.id);
      expect(blocked.status).toBe(409);
      expect(blocked.json.error.code).toBe('TRANSACTION_HAS_REFUNDS');

      expect((await remove(r1.refund.id)).status).toBe(200);
      const d = (await detail(inc.id)).json.data;
      expect(d.status).toBe('completed');
      expect(d.refundSummary.refundedAmount).toBe('0.00');
      expect((await remove(inc.id)).status).toBe(200);
    });

    it('keeps a cancelled original cancelled when its cancelled refund is deleted', async () => {
      const inc = (await createIncome()).json.data;
      const r1 = (await refund(inc.id, { amount: '150.00' })).json.data;
      const cancelled = await cancel(r1.refund.id, { reason: 'refund entered twice', version: 1 });
      expect(cancelled.status).toBe(200);
      const second = await cancel(inc.id, { reason: 'income entered twice', version: 2 });
      expect(second.status).toBe(200);
      expect((await remove(r1.refund.id)).status).toBe(200);
      expect((await detail(inc.id)).json.data.status).toBe('cancelled');
    });

    it('deletes an income with only cancelled refunds and their idempotency keys', async () => {
      const inc = (await createIncome()).json.data;
      const r1 = (await refund(inc.id, { amount: '150.00' })).json.data;
      const cancelled = await cancel(r1.refund.id, { reason: 'refund entered twice', version: 1 });
      expect(cancelled.status).toBe(200);
      const res = await remove(inc.id);
      expect(res.status).toBe(200);
      expect((await detail(r1.refund.id)).status).toBe(404);
      const keys = await db.orm.public.IdempotencyKey.where({ userId: adminId }).all();
      const left = keys.filter(k => JSON.stringify(k.responseBody).includes(inc.id)
        || JSON.stringify(k.responseBody).includes(r1.refund.id));
      expect(left).toHaveLength(0);
      const log = await db.orm.public.AuditLog
        .where({ entityId: inc.id, action: 'transaction.deleted' }).first();
      expect(log).not.toBeNull();
    });
  });
});
