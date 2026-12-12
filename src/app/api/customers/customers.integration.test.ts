import { randomBytes, randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { GET as txnList } from '../transactions/route';
import { POST as deactivatePost } from './[customerId]/deactivate/route';
import { POST as reactivatePost } from './[customerId]/reactivate/route';
import { DELETE as deleteHandler, GET as detailGet, PATCH as patchHandler } from './[customerId]/route';
import { GET as listGet, POST as createPost } from './route';

// Integration: real database + real JWT sessions. Requires a MIGRATED and SEEDED *test*
// database (npm run seed); refuses to run against a URL without "test".
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('customers', databaseUrl, describe);

interface IResult {
  readonly status: number;
  readonly json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(
  handler: THandler,
  method: string,
  options: { token?: string; body?: unknown; query?: string; id?: string },
): Promise<IResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  const req = new NextRequest(`http://localhost/api/x${options.query ?? ''}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const res = await handler(req, { params: Promise.resolve({ customerId: options.id ?? '' }) } as never);
  let json: unknown = null;
  try { json = JSON.parse(await res.text()); } catch { json = null; }
  return { status: res.status, json };
}

SUITE('Customers API (CUS-01..CUS-06)', () => {
  // Letters only: a digit in the tag would make the customer search also match phone numbers, so
  // leftover customers from earlier runs could leak into this run's search results.
  const tag = Array.from(randomBytes(6), byte => String.fromCharCode(97 + (byte % 26))).join('');
  const n = (label: string): string => `${label} ${tag}`;
  const phoneSeed = String(Math.floor(Math.random() * 9_000_000) + 1_000_000);
  let admin = '';
  let adminId = '';
  let staff = '';
  let staffId = '';
  let paymentMethodId = '';
  let categoryId = '';

  async function makeUser(roleName: string): Promise<[string, string]> {
    const orm = db.orm.public;
    const role = await orm.Role.where({ name: roleName }).first();
    if (!role) throw new Error(`role ${roleName} missing; run npm run seed`);
    const user = await orm.User.create({
      name: `${roleName} ${tag}`,
      email: `${roleName.toLowerCase()}-${randomUUID().slice(0, 6)}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'),
      roleId: role.id,
    });
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const { token } = await signAccessToken({
      userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion,
    });
    return [token, user.id];
  }

  const create = (body: unknown, token = admin): Promise<IResult> =>
    call(createPost as THandler, 'POST', { token, body });
  const list = (query = '', token = admin): Promise<IResult> =>
    call(listGet as THandler, 'GET', { token, query });
  const detail = (id: string, token = admin): Promise<IResult> =>
    call(detailGet as THandler, 'GET', { token, id });
  const patch = (id: string, body: unknown, token = admin): Promise<IResult> =>
    call(patchHandler as THandler, 'PATCH', { token, body, id });
  const remove = (id: string, token = admin): Promise<IResult> =>
    call(deleteHandler as THandler, 'DELETE', { token, id });
  const deactivate = (id: string, token = admin): Promise<IResult> =>
    call(deactivatePost as THandler, 'POST', { token, id });
  const reactivate = (id: string, token = admin): Promise<IResult> =>
    call(reactivatePost as THandler, 'POST', { token, id });
  const mkCustomer = async (label: string, extra: Record<string, unknown> = {}): Promise<string> =>
    (await create({ name: n(label), ...extra })).json.data.id;

  interface ITxn {
    type: 'income' | 'refund';
    total: string;
    customerId: string;
    occurredAt: string;
    status?: 'completed' | 'cancelled' | 'partially_refunded' | 'refunded';
    originalTransactionId?: string;
    refunded?: string;
    recordedById?: string;
  }
  async function mkTxn(t: ITxn): Promise<string> {
    const cancelled = t.status === 'cancelled';
    const row = await db.orm.public.Transaction.create({
      referenceNo: `T-${randomUUID().slice(0, 12)}`,
      type: t.type,
      status: t.status ?? 'completed',
      occurredAt: new Date(t.occurredAt),
      categoryId,
      customerId: t.customerId,
      unitPrice: t.total, subtotal: t.total, total: t.total,
      refundedAmount: t.refunded ?? '0.00',
      paymentMethodId,
      recordedById: t.recordedById ?? adminId,
      originalTransactionId: t.originalTransactionId ?? null,
      refundReason: t.type === 'refund' ? 'test refund' : null,
      cancelledAt: cancelled ? new Date() : null,
      cancelledById: cancelled ? adminId : null,
      cancelledReason: cancelled ? 'test' : null,
    } as never);
    return row.id;
  }

  beforeAll(async () => {
    [admin, adminId] = await makeUser('Admin');
    [staff, staffId] = await makeUser('Staff');
    paymentMethodId = (await db.orm.public.PaymentMethod.create({ name: n('PM'), code: `pm_${tag.replace(/[^a-z0-9]/gi, '').toLowerCase()}` })).id;
    categoryId = (await db.orm.public.Category.create({ name: n('Cat') })).id;
  });

  describe('authorization', () => {
    it('requires a token and the right permission per endpoint', async () => {
      expect((await call(listGet as THandler, 'GET', {})).status).toBe(401);
      const id = await mkCustomer('Authz');
      // Staff: view + create only.
      expect((await list('', staff)).status).toBe(200);
      expect((await detail(id, staff)).status).toBe(200);
      expect((await create({ name: n('Staff quick add') }, staff)).status).toBe(201);
      for (const res of [
        await patch(id, { name: n('Nope') }, staff),
        await deactivate(id, staff),
        await reactivate(id, staff),
      ]) {
        expect(res.status).toBe(403);
        expect(res.json.error.code).toBe('PERMISSION_DENIED');
      }
    });
  });

  describe('CUS-02 create', () => {
    it('creates with name only (active, nulls, creator, audit)', async () => {
      const res = await create({ name: `  ${n('Only Name')}  ` });
      expect(res.status).toBe(201);
      expect(res.json.data).toMatchObject({
        name: n('Only Name'), phone: null, email: null, notes: null, status: 'active',
      });
      expect(res.json.meta.requestId).toBeTruthy();
      const row = await db.orm.public.Customer.where({ id: res.json.data.id }).first();
      expect(row?.createdById).toBe(adminId);
      const audit = await db.orm.public.AuditLog.where({ entityId: res.json.data.id }).first();
      expect(audit).toMatchObject({ action: 'customer.created', entityType: 'customer', userId: adminId });
      expect(audit?.requestId).toBe(res.json.meta.requestId);
    });
    it('normalizes a 10-digit phone to +91 and lowercases email', async () => {
      const res = await create({ name: n('Full'), phone: `98${phoneSeed}0`.slice(0, 10), email: 'Anu@Example.COM', notes: 'regular' });
      expect(res.status).toBe(201);
      expect(res.json.data.phone).toBe(`+91${`98${phoneSeed}0`.slice(0, 10)}`);
      expect(res.json.data.email).toBe('anu@example.com');
      expect(res.json.data.notes).toBe('regular');
    });
    it('validates input', async () => {
      for (const body of [
        {},
        { name: '' },
        { name: ' ' },
        { name: 'A' },
        { name: 'x'.repeat(101) },
        { name: 'Valid', phone: '12345' },
        { name: 'Valid', phone: 'abcdefghij' },
        { name: 'Valid', email: 'not-an-email' },
        { name: 'Valid', notes: { a: 1 } },
        { name: 'Valid', status: 'inactive' },
        { name: 'Valid', id: randomUUID() },
        { name: 'Valid', createdBy: randomUUID() },
        { name: 'Valid', businessId: 'x' },
      ]) {
        const res = await create(body);
        expect(res.status, JSON.stringify(body)).toBe(422);
        expect(res.json.error.code).toBe('VALIDATION_FAILED');
      }
      expect((await create({ name: n('Nulls'), phone: null, email: null, notes: null })).status).toBe(201);
    });
    it('rejects a duplicate phone with existingCustomerId (and hides DB internals)', async () => {
      const phone = `+9198${phoneSeed}1`.slice(0, 13);
      const first = await create({ name: n('Phone owner'), phone });
      expect(first.status).toBe(201);
      const dup = await create({ name: n('Phone dup'), phone: phone.replace('+91', '') });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('CUSTOMER_PHONE_TAKEN');
      expect(dup.json.error.details).toEqual({ existingCustomerId: first.json.data.id });
      expect(JSON.stringify(dup.json)).not.toMatch(/unique|constraint|customers_/i);
    });
    it('lets exactly one of N concurrent same-phone creates win', async () => {
      const phone = `+9197${phoneSeed}2`.slice(0, 13);
      const results = await Promise.all(Array.from({ length: 6 }, (_, i) => create({ name: n(`Race ${i}`), phone })));
      expect(results.filter(r => r.status === 201)).toHaveLength(1);
      const winner = results.find(r => r.status === 201)?.json.data.id;
      for (const loser of results.filter(r => r.status !== 201)) {
        expect(loser.status).toBe(409);
        expect(loser.json.error.code).toBe('CUSTOMER_PHONE_TAKEN');
        expect(loser.json.error.details.existingCustomerId).toBe(winner);
      }
    });
  });

  describe('statistics, CUS-01 and CUS-03', () => {
    let a = '';
    let b = '';
    let c = '';
    beforeAll(async () => {
      const sName = (l: string): string => `Stats ${tag} ${l}`;
      a = (await create({ name: sName('A'), phone: `+9196${phoneSeed}3`.slice(0, 13), email: `stats-a-${tag}@example.test` })).json.data.id;
      b = (await create({ name: sName('B') })).json.data.id;
      c = (await create({ name: sName('C') })).json.data.id;
      const inc1 = await mkTxn({ type: 'income', total: '1000.00', customerId: a, occurredAt: '2026-09-01T10:00:00Z' });
      await mkTxn({ type: 'income', total: '500.00', customerId: a, occurredAt: '2026-09-30T10:00:00Z', status: 'cancelled' });
      const inc3 = await mkTxn({
        type: 'income', total: '300.00', customerId: a, occurredAt: '2026-09-22T10:40:00Z',
        status: 'partially_refunded', refunded: '100.00',
      });
      await mkTxn({ type: 'refund', total: '100.00', customerId: a, occurredAt: '2026-09-23T10:00:00Z', originalTransactionId: inc3 });
      await mkTxn({ type: 'refund', total: '50.00', customerId: a, occurredAt: '2026-09-24T10:00:00Z', originalTransactionId: inc1, status: 'cancelled' });
      await mkTxn({ type: 'income', total: '200.00', customerId: b, occurredAt: '2026-10-05T10:00:00Z' });
    });

    it('computes totals: cancelled excluded, refunds subtracted, exact decimals', async () => {
      const res = await detail(a);
      expect(res.status).toBe(200);
      expect(res.json.data.stats).toEqual({
        totalPurchases: '1200.00',
        transactionCount: 2,
        lastPurchaseAt: '2026-09-22T16:10:00+05:30',
        outstandingAmount: null,
      });
      expect(res.json.data.firstPurchaseAt).toBe('2026-09-01T15:30:00+05:30');
    });
    it('returns zeros and nulls for a customer without purchases', async () => {
      const res = await detail(c);
      expect(res.json.data.stats).toEqual({
        totalPurchases: '0.00', transactionCount: 0, lastPurchaseAt: null, outstandingAmount: null,
      });
      expect(res.json.data.firstPurchaseAt).toBeNull();
    });
    it('detail has notes, createdAt, createdBy and matches the list row exactly', async () => {
      const d = (await detail(a)).json.data;
      expect(d.createdBy).toEqual({ id: adminId, name: `Admin ${tag}` });
      expect(d).toHaveProperty('notes');
      expect(d).toHaveProperty('createdAt');
      expect(d.allowedActions).toEqual(['edit', 'deactivate', 'delete']);
      const row = (await list(`?search=${encodeURIComponent(`Stats ${tag} A`)}`)).json.data[0];
      expect(row.stats).toEqual(d.stats);
      expect(row).not.toHaveProperty('notes');
    });
    it('sorts by every supported field, deterministically', async () => {
      const q = `search=Stats%20${tag}`;
      const names = async (sortBy: string, sortOrder: string): Promise<string[]> =>
        (await list(`?${q}&sortBy=${sortBy}&sortOrder=${sortOrder}`)).json.data.map((r: { name: string }) => r.name.split(' ')[2]);
      expect(await names('name', 'asc')).toEqual(['A', 'B', 'C']);
      expect(await names('name', 'desc')).toEqual(['C', 'B', 'A']);
      expect(await names('totalPurchases', 'desc')).toEqual(['A', 'B', 'C']);
      expect(await names('totalPurchases', 'asc')).toEqual(['C', 'B', 'A']);
      expect(await names('transactionCount', 'desc')).toEqual(['A', 'B', 'C']);
      expect(await names('transactionCount', 'asc')).toEqual(['C', 'B', 'A']);
      expect(await names('lastPurchaseAt', 'desc')).toEqual(['B', 'A', 'C']);
      expect(await names('lastPurchaseAt', 'asc')).toEqual(['A', 'B', 'C']);
    });
    it('paginates without changing stats', async () => {
      const q = `?search=Stats%20${tag}&sortBy=totalPurchases&sortOrder=desc&limit=2`;
      const p1 = await list(`${q}&page=1`);
      const p2 = await list(`${q}&page=2`);
      expect(p1.json.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect(p1.json.data).toHaveLength(2);
      expect(p2.json.data).toHaveLength(1);
      expect(p1.json.data[0].stats.totalPurchases).toBe('1200.00');
      expect(p2.json.data[0].stats.totalPurchases).toBe('0.00');
    });
    it('searches by name, email and phone (normalized or partial), no duplicate rows', async () => {
      const byName = await list(`?search=${encodeURIComponent(`stats ${tag} a`)}`);
      expect(byName.json.data.map((r: { id: string }) => r.id)).toEqual([a]);
      expect((await list(`?search=${encodeURIComponent(`stats-a-${tag}@example`)}`)).json.data[0].id).toBe(a);
      const phone = (await detail(a)).json.data.phone as string;
      for (const term of [phone, phone.replace('+91', ''), phone.slice(-6)]) {
        const res = await list(`?search=${encodeURIComponent(term)}&status=all`);
        expect(res.json.data.filter((r: { id: string }) => r.id === a)).toHaveLength(1);
      }
      expect((await list('?search=%25a')).json.data.every((r: { name: string; email: string | null; phone: string | null }) =>
        /%a/i.test(`${r.name}${r.email ?? ''}${r.phone ?? ''}`))).toBe(true);
    });
    it('rejects invalid query parameters with 400', async () => {
      for (const q of ['?status=deleted', '?sortBy=email', '?sortOrder=up', '?limit=1000', '?limit=0', '?page=0', '?search=a']) {
        const res = await list(q);
        expect(res.status, q).toBe(400);
        expect(res.json.error.code).toBe('BAD_REQUEST');
      }
    });
    it('ignores unknown params and reports pagination, sort and applied filters in meta', async () => {
      const res = await list(`?bogus=1&search=Stats%20${tag}&status=all&sortBy=totalPurchases&sortOrder=desc&limit=2`);
      expect(res.status).toBe(200);
      expect(res.json.data).toBeInstanceOf(Array);
      expect(res.json.meta).toMatchObject({
        page: 1, limit: 2, total: 3, totalPages: 2, hasNextPage: true,
        sortBy: 'totalPurchases', sortOrder: 'desc',
        appliedFilters: { status: 'all', search: `Stats ${tag}` },
      });
      expect(res.json.meta.requestId).toBeTruthy();
      expect(res.json.data[0]).not.toHaveProperty('meta');
      const defaults = await list();
      expect(defaults.json.meta).toMatchObject({
        page: 1, limit: 20, sortBy: 'name', sortOrder: 'asc', appliedFilters: { status: 'active', search: null },
      });
    });
    it('404 for unknown, 422 for malformed ids', async () => {
      const missing = await detail(randomUUID());
      expect(missing.status).toBe(404);
      expect(missing.json.error.code).toBe('CUSTOMER_NOT_FOUND');
      expect((await detail('nope')).status).toBe(422);
    });
  });

  describe('CUS-04 update', () => {
    it('sets, returns and clears company', async () => {
      const id = await mkCustomer('Company');
      const set = await patch(id, { company: '  Acme Traders ' });
      expect(set.status).toBe(200);
      expect(set.json.data.company).toBe('Acme Traders');
      const cleared = await patch(id, { company: '' });
      expect(cleared.json.data.company).toBeNull();
    });

    it('updates supplied fields only, clears with null, audits old/new', async () => {
      const id = await mkCustomer('Edit', { phone: `+9195${phoneSeed}4`.slice(0, 13), email: 'e@example.test', notes: 'keep' });
      const res = await patch(id, { name: n('Edited'), email: 'NEW@example.test' });
      expect(res.status).toBe(200);
      expect(res.json.data).toMatchObject({ name: n('Edited'), email: 'new@example.test', notes: 'keep' });
      expect(res.json.data.phone).toBe(`+9195${phoneSeed}4`.slice(0, 13));
      expect(res.json.data).toHaveProperty('stats');
      const cleared = await patch(id, { phone: null, email: null, notes: null });
      expect(cleared.json.data).toMatchObject({ phone: null, email: null, notes: null, name: n('Edited') });
      const row = await db.orm.public.Customer.where({ id }).first();
      expect(row?.updatedById).toBe(adminId);
      const audits = await db.orm.public.AuditLog.where({ entityId: id, action: 'customer.updated' }).all();
      expect(audits).toHaveLength(2);
      expect(JSON.stringify(audits[0]?.changes)).toContain(n('Edited'));
      expect(JSON.stringify(audits.map(x => x.changes))).not.toContain('keep');
    });
    it('rejects empty body, status/id changes, bad values and duplicate phones', async () => {
      const id = await mkCustomer('Edit 2');
      const owner = (await create({ name: n('Owner'), phone: `+9194${phoneSeed}5`.slice(0, 13) })).json.data;
      expect((await patch(id, {})).status).toBe(422);
      expect((await patch(id, { status: 'inactive' })).status).toBe(422);
      expect((await patch(id, { id: randomUUID() })).status).toBe(422);
      expect((await patch(id, { phone: '123' })).status).toBe(422);
      expect((await patch(id, { email: 'bad' })).status).toBe(422);
      const dup = await patch(id, { phone: owner.phone });
      expect(dup.status).toBe(409);
      expect(dup.json.error.details).toEqual({ existingCustomerId: owner.id });
      expect((await patch(randomUUID(), { name: n('Ghost') })).status).toBe(404);
      // Re-sending its own phone is fine.
      expect((await patch(owner.id, { phone: owner.phone })).status).toBe(200);
    });
  });

  describe('CUS-05 / CUS-06 deactivate and reactivate', () => {
    it('deactivates without deleting, keeps history, and toggles list visibility', async () => {
      const id = await mkCustomer('Toggle', { phone: `+9193${phoneSeed}6`.slice(0, 13) });
      const txn = await mkTxn({ type: 'income', total: '40.00', customerId: id, occurredAt: '2026-09-02T10:00:00Z' });
      const off = await deactivate(id);
      expect(off.status).toBe(200);
      expect(off.json.data.status).toBe('inactive');
      expect(off.json.data.allowedActions).toEqual(['edit', 'reactivate', 'delete']);
      const repeat = await deactivate(id);
      expect(repeat.status).toBe(409);
      expect(repeat.json.error.code).toBe('CUSTOMER_ALREADY_INACTIVE');
      const search = `&search=${encodeURIComponent(n('Toggle'))}`;
      expect((await list(`?${search}`)).json.data).toHaveLength(0);
      expect((await list(`?status=inactive${search}`)).json.data).toHaveLength(1);
      expect((await list(`?status=all${search}`)).json.data).toHaveLength(1);
      const stillThere = await detail(id);
      expect(stillThere.status).toBe(200);
      expect(stillThere.json.data.stats.totalPurchases).toBe('40.00');
      expect((await db.orm.public.Transaction.where({ id: txn }).first())?.customerId).toBe(id);
      // Never hard-deleted / not cascade-deletable.
      await expect(db.orm.public.Customer.where({ id }).delete()).rejects.toThrow();
      const on = await reactivate(id);
      expect(on.status).toBe(200);
      expect(on.json.data.status).toBe('active');
      const again = await reactivate(id);
      expect(again.status).toBe(409);
      expect(again.json.error.code).toBe('CUSTOMER_ALREADY_ACTIVE');
      expect((await list(`?${search}`)).json.data).toHaveLength(1);
      const actions = (await db.orm.public.AuditLog.where({ entityId: id }).all()).map(x => x.action);
      expect(actions).toEqual(expect.arrayContaining(['customer.deactivated', 'customer.reactivated']));
      expect((await deactivate(randomUUID())).status).toBe(404);
    });
    it('an inactive customer keeps its phone reserved (create returns the inactive id)', async () => {
      const phone = `+9192${phoneSeed}7`.slice(0, 13);
      const id = (await create({ name: n('Reserved'), phone })).json.data.id;
      await deactivate(id);
      const dup = await create({ name: n('Reserved dup'), phone });
      expect(dup.status).toBe(409);
      expect(dup.json.error.details.existingCustomerId).toBe(id);
    });
  });

  describe('transaction history via TXN-01 (no duplicate endpoint)', () => {
    it('filters by customerId and enforces view_own / view_all scope', async () => {
      const id = await mkCustomer('History');
      const other = await mkCustomer('History other');
      await mkTxn({ type: 'income', total: '10.00', customerId: id, occurredAt: '2026-09-03T10:00:00Z', recordedById: adminId });
      await mkTxn({ type: 'income', total: '20.00', customerId: id, occurredAt: '2026-09-04T10:00:00Z', recordedById: staffId });
      await mkTxn({ type: 'income', total: '30.00', customerId: other, occurredAt: '2026-09-05T10:00:00Z', recordedById: adminId });
      await mkTxn({ type: 'income', total: '40.00', customerId: id, occurredAt: '2026-09-06T10:00:00Z', status: 'cancelled' });
      const asAdmin = await call(txnList as THandler, 'GET', { token: admin, query: `?customerId=${id}` });
      expect(asAdmin.status).toBe(200);
      const adminRows = asAdmin.json.data as Array<{ customer: { id: string }; total: string }>;
      expect(adminRows.every(r => r.customer.id === id)).toBe(true);
      expect(adminRows.map(r => r.total).sort()).toEqual(['10.00', '20.00', '40.00']);
      const asStaff = await call(txnList as THandler, 'GET', { token: staff, query: `?customerId=${id}` });
      expect(asStaff.json.data.map((r: { total: string }) => r.total)).toEqual(['20.00']);
      // customer:view alone never widens transaction scope.
      expect(asStaff.json.meta.scope).toBe('own');
    });
  });

  describe('CUS-07 delete (admin only)', () => {
    it('is refused without customer:delete', async () => {
      const id = await mkCustomer('NoDelete');
      expect((await remove(id, staff)).status).toBe(403);
      expect((await detail(id)).status).toBe(200);
    });

    it('deletes an unused customer and audits it', async () => {
      const id = await mkCustomer('Unused');
      const res = await remove(id);
      expect(res.status).toBe(200);
      expect((await detail(id)).status).toBe(404);
      const logs = await db.orm.public.AuditLog.where({ entityId: id, action: 'customer.deleted' }).all();
      expect(logs).toHaveLength(1);
      expect((await remove(id)).status).toBe(404);
    });

    it('refuses a customer with transactions and keeps it', async () => {
      const id = await mkCustomer('Used');
      await mkTxn({ type: 'income', total: '10.00', customerId: id, occurredAt: new Date().toISOString() });
      const res = await remove(id);
      expect(res.status).toBe(409);
      expect(res.json.error.code).toBe('CUSTOMER_IN_USE');
      expect((await detail(id)).status).toBe(200);
    });
  });
});
