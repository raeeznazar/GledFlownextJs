import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';
import { validatePaymentMethod } from '@/lib/transactions/references';

import { GET as businessGet, PATCH as businessPatch } from '../business/route';
import { POST as setupPost } from '../business/setup/route';
import { GET as txnDetailGet } from '../transactions/[transactionId]/route';
import { POST as deactivatePost } from './[paymentMethodId]/deactivate/route';
import { PATCH as updatePatch } from './[paymentMethodId]/route';
import { POST as reactivatePost } from './[paymentMethodId]/reactivate/route';
import { GET as listGet, POST as createPost } from './route';

import type { TTestJson } from '@/lib/common/test-json';

// Spec section 12 (BIZ-01..03, PAY-01..05). Real DB + JWT sessions; refuses to run unless the DB name ends in "_test".
const SUITE = selectIntegrationSuite('payment-methods', process.env['DATABASE_URL'] ?? '', describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

SUITE('Business profile & payment methods (section 12)', () => {
  const tag = randomUUID().replace(/-/g, '').slice(0, 8);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const created: string[] = [];
  let original: { id: string; name: string; businessType: string; currency: string; timezone: string; setupCompleted: boolean };

  async function makeUser(label: string, keys: string[]): Promise<void> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Biz ${label} ${tag}`, description: 'test', experience: 'operations' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`, email: `biz-${label}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'), roleId: role.id,
    });
    const session = await orm.Session.create({ userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) });
    tokens[label] = (await signAccessToken({ userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion })).token;
    ids[label] = user.id;
  }

  async function call(handler: THandler, url: string, method: string, token: string | null | undefined, body?: unknown, params: object = {}): Promise<IResult> {
    const headers: Record<string, string> = {};
    const bearer = token === null ? undefined : (token ?? tokens['admin']);
    if (bearer) headers['authorization'] = `Bearer ${bearer}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const req = new NextRequest(`http://localhost${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve(params) } as never);
    return { status: res.status, json: await res.json() };
  }
  const create = (body: unknown, token?: string | null) => call(createPost as THandler, '/api/payment-methods', 'POST', token, body);
  const list = (query: string, token?: string | null) => call(listGet as THandler, `/api/payment-methods${query}`, 'GET', token);
  const patch = (id: string, body: unknown, token?: string | null) => call(updatePatch as THandler, `/api/payment-methods/${id}`, 'PATCH', token, body, { paymentMethodId: id });
  const deactivate = (id: string, token?: string | null) => call(deactivatePost as THandler, `/x`, 'POST', token, undefined, { paymentMethodId: id });
  const reactivate = (id: string, token?: string | null) => call(reactivatePost as THandler, `/x`, 'POST', token, undefined, { paymentMethodId: id });
  const code = (suffix: string) => `t${tag}_${suffix}`;
  async function make(suffix: string, extra: Record<string, unknown> = {}): Promise<string> {
    const res = await create({ name: `PM ${suffix} ${tag}`, code: code(suffix), ...extra });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    created.push(res.json.data.id);
    return res.json.data.id as string;
  }
  const auditFor = (entityId: string) => db.orm.public.AuditLog.where({ entityId }).all();

  beforeAll(async () => {
    await makeUser('admin', ['settings:manage', 'transaction:view_all']);
    await makeUser('nobody', ['item:view']);
    const row = await db.orm.public.BusinessSettings.first();
    if (!row) throw new Error('business_settings row missing in the test database');
    original = { id: row.id, name: row.name, businessType: row.businessType, currency: row.currency, timezone: row.timezone, setupCompleted: row.setupCompleted };
  });

  afterAll(async () => {
    const orm = db.orm.public;
    await orm.BusinessSettings.where({ id: original.id }).update({ ...original });
    for (const id of created) {
      await orm.Transaction.where({ paymentMethodId: id }).deleteAll();
      await orm.AuditLog.where({ entityId: id }).deleteAll();
      await orm.PaymentMethod.where({ id }).deleteAll();
    }
    await orm.AuditLog.where({ entityId: original.id }).deleteAll();
  });

  describe('BIZ-01 / BIZ-02', () => {
    it('BIZ-01 returns the singleton profile', async () => {
      const { status, json } = await call(businessGet as THandler, '/api/business', 'GET', undefined);
      expect(status).toBe(200);
      expect(json.data).toMatchObject({ id: original.id, name: original.name, currency: original.currency, logoUrl: null });
      expect(Object.keys(json.data).sort()).toEqual(['businessType', 'createdAt', 'currency', 'id', 'logoUrl', 'name', 'setupCompleted', 'timezone', 'updatedAt']);
    });
    it('403 without settings:manage, 401 without a token', async () => {
      expect((await call(businessGet as THandler, '/api/business', 'GET', tokens['nobody'])).status).toBe(403);
      expect((await call(businessGet as THandler, '/api/business', 'GET', null)).status).toBe(401);
      expect((await call(businessPatch as THandler, '/api/business', 'PATCH', tokens['nobody'], { name: 'Hacked' })).status).toBe(403);
    });
    it('BIZ-02 updates name/type/currency/timezone, writes one audit row, keeps one settings row', async () => {
      const before = await db.orm.public.AuditLog.where({ entityId: original.id, action: 'business.updated' }).all();
      const body = { name: `Gled ${tag}`, businessType: 'printing', currency: 'USD', timezone: 'Europe/Berlin' };
      const { status, json } = await call(businessPatch as THandler, '/api/business', 'PATCH', undefined, body);
      expect(status).toBe(200);
      expect(json.data).toMatchObject({ id: original.id, ...body });
      const after = await db.orm.public.AuditLog.where({ entityId: original.id, action: 'business.updated' }).all();
      expect(after.length).toBe(before.length + 1);
      expect(after.at(-1)?.userId ?? after[0]?.userId).toBe(ids['admin']);
      expect(await db.orm.public.BusinessSettings.all()).toHaveLength(1);
    });
    it('a no-op update writes no audit row', async () => {
      const count = async () => (await db.orm.public.AuditLog.where({ entityId: original.id, action: 'business.updated' }).all()).length;
      const before = await count();
      expect((await call(businessPatch as THandler, '/api/business', 'PATCH', undefined, { currency: 'USD' })).status).toBe(200);
      expect(await count()).toBe(before);
    });
    it('rejects empty body, bad currency, bad timezone, unknown keys with 422', async () => {
      for (const body of [{}, { currency: 'XXX1' }, { currency: 'usd' }, { currency: 'ZZZ' }, { timezone: 'Mars/Base' }, { name: 'A' }, { id: randomUUID() }, { setupCompleted: false }]) {
        const res = await call(businessPatch as THandler, '/api/business', 'PATCH', undefined, body);
        expect([res.status, res.json.error.code], JSON.stringify(body)).toEqual([422, 'VALIDATION_FAILED']);
      }
    });
    it('changing currency does not touch transactions', async () => {
      const pm = await make('hist');
      const txn = await db.orm.public.Transaction.create({
        referenceNo: `BIZ-${randomUUID().slice(0, 16)}`, type: 'income', status: 'completed', quantity: '1', discountAmount: '0.00',
        total: '10.00', unitPrice: '10.00', subtotal: '10.00', occurredAt: new Date('2015-01-01T06:00:00Z'), paymentMethodId: pm, recordedById: ids['admin'],
      } as never);
      const snapshot = JSON.stringify(await db.orm.public.Transaction.where({ id: txn.id }).first());
      await call(businessPatch as THandler, '/api/business', 'PATCH', undefined, { currency: 'EUR' });
      expect(JSON.stringify(await db.orm.public.Transaction.where({ id: txn.id }).first())).toBe(snapshot);
    });
  });

  describe('BIZ-03 setup', () => {
    const setup = (body: unknown, token?: string | null) => call(setupPost as THandler, '/api/business/setup', 'POST', token, body);
    const body = () => ({ name: `Setup ${tag}`, businessType: 'printing', currency: 'INR', timezone: 'Asia/Kolkata' });
    it('409 BUSINESS_ALREADY_SETUP when setup is already completed', async () => {
      await db.orm.public.BusinessSettings.where({ id: original.id }).update({ setupCompleted: true });
      const res = await setup(body());
      expect([res.status, res.json.error.code]).toEqual([409, 'BUSINESS_ALREADY_SETUP']);
    });
    it('completes once (concurrent attempts: exactly one wins) and audits it', async () => {
      await db.orm.public.BusinessSettings.where({ id: original.id }).update({ setupCompleted: false });
      const results = await Promise.all([setup(body()), setup(body())]);
      expect(results.map(r => r.status).sort()).toEqual([200, 409]);
      const ok = results.find(r => r.status === 200)!;
      expect(ok.json.data).toEqual({ setupCompleted: true, business: { name: `Setup ${tag}`, businessType: 'printing', currency: 'INR', timezone: 'Asia/Kolkata' } });
      const audit = await db.orm.public.AuditLog.where({ entityId: original.id, action: 'business.setup_completed' }).all();
      expect(audit.length).toBeGreaterThanOrEqual(1);
    });
    it('validates and authorizes', async () => {
      expect((await setup({ name: 'X' })).status).toBe(422);
      expect((await setup(body(), tokens['nobody'])).status).toBe(403);
      expect((await setup(body(), null)).status).toBe(401);
    });
  });

  describe('PAY-02 create', () => {
    it('creates an active method with usageCount 0 and an audit row', async () => {
      const id = await make('create', { description: 'UPI payments', sortOrder: 7 });
      const { json } = await list(`?search=${code('create')}`);
      expect(json.data[0]).toMatchObject({ id, code: code('create'), description: 'UPI payments', sortOrder: 7, isActive: true, usageCount: 0 });
      expect((await auditFor(id)).map(a => a.action)).toEqual(['payment_method.created']);
    });
    it('409 on a duplicate code (and on a duplicate name, case-insensitively)', async () => {
      await make('dup');
      const sameCode = await create({ name: `Other ${tag}`, code: code('dup') });
      expect([sameCode.status, sameCode.json.error.code]).toEqual([409, 'DUPLICATE_PAYMENT_METHOD_CODE']);
      const sameName = await create({ name: `pm dup ${tag}`.toUpperCase(), code: code('dup2') });
      expect([sameName.status, sameName.json.error.code]).toEqual([409, 'DUPLICATE_PAYMENT_METHOD_NAME']);
    });
    it('two simultaneous creates of one code: one 201, one 409', async () => {
      const results = await Promise.all([1, 2].map(i => create({ name: `Race ${i} ${tag}`, code: code('race') })));
      results.filter(r => r.status === 201).forEach(r => created.push(r.json.data.id));
      expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    });
    it('422 for invalid bodies; 403/401 for access', async () => {
      for (const body of [{}, { name: 'X', code: 'ok_code' }, { name: 'Valid', code: 'Bad-Code' }, { name: 'Valid', code: 'ok_code', isActive: false }, { name: 'Valid', code: 'ok_code', sortOrder: 'a' }]) {
        expect((await create(body)).status, JSON.stringify(body)).toBe(422);
      }
      expect((await create({ name: 'Valid', code: 'ok_code' }, tokens['nobody'])).status).toBe(403);
      expect((await create({ name: 'Valid', code: 'ok_code' }, null)).status).toBe(401);
    });
  });

  describe('PAY-01 list', () => {
    it('lists active and inactive, searches name and code, sorts and paginates in SQL', async () => {
      const a = await make('l1', { sortOrder: 9001 });
      const b = await make('l2', { sortOrder: 9002 });
      const c = await make('l3', { sortOrder: 9003 });
      await deactivate(b);
      const all = await list(`?search=${tag}&limit=2&page=1`);
      expect(all.status).toBe(200);
      expect(all.json.meta).toMatchObject({ page: 1, limit: 2, sortBy: 'sortOrder', sortOrder: 'asc' });
      expect(all.json.meta.total).toBeGreaterThanOrEqual(3);
      const ordered = (await list(`?search=${tag}&status=all&sortBy=sortOrder&sortOrder=desc&limit=100`)).json.data.map((m: TTestJson) => m.id).filter((id: string) => [a, b, c].includes(id));
      expect(ordered).toEqual([c, b, a]);
      expect((await list(`?search=${tag}&status=inactive&limit=100`)).json.data.map((m: TTestJson) => m.id)).toContain(b);
      expect((await list(`?search=${tag}&status=active&limit=100`)).json.data.map((m: TTestJson) => m.id)).not.toContain(b);
      expect((await list(`?search=${code('l3')}`)).json.data).toHaveLength(1); // by code
      expect((await list(`?search=${encodeURIComponent(`PM l3 ${tag}`)}`)).json.data).toHaveLength(1); // by name
      expect((await list(`?search=%25%25`)).json.data.length).toBe(0); // wildcard is literal
    });
    it('usageCount counts transactions (not drafts) referencing the method', async () => {
      const id = await make('usage');
      const cancelledFields = { cancelledAt: new Date(), cancelledById: ids['admin'], cancelledReason: 'test' };
      const mk = (status: string) => db.orm.public.Transaction.create({
        referenceNo: `PMU-${randomUUID().slice(0, 16)}`, type: 'income', status, quantity: '1', discountAmount: '0.00', total: '1.00', unitPrice: '1.00', subtotal: '1.00',
        occurredAt: new Date('2015-01-02T06:00:00Z'), paymentMethodId: id, recordedById: ids['admin'],
        ...(status === 'cancelled' ? cancelledFields : {}),
      } as never);
      await mk('completed'); await mk('completed'); await mk('cancelled'); await mk('draft');
      expect((await list(`?search=${code('usage')}`)).json.data[0].usageCount).toBe(3);
    });
    it('400 for bad query, 403/401 for access', async () => {
      for (const q of ['?status=x', '?sortBy=code', '?limit=101', '?page=0']) expect((await list(q)).status, q).toBe(400);
      expect((await list('', tokens['nobody'])).status).toBe(403);
      expect((await list('', null)).status).toBe(401);
    });
  });

  describe('PAY-03 update', () => {
    it('renames, re-describes and reorders; code and id stay; audit row written', async () => {
      const id = await make('upd');
      const res = await patch(id, { name: `Renamed ${tag}`, description: 'new', sortOrder: 3 });
      expect(res.status).toBe(200);
      expect(res.json.data).toMatchObject({ id, name: `Renamed ${tag}`, code: code('upd'), description: 'new', sortOrder: 3, isActive: true });
      expect((await patch(id, { description: null })).json.data.description).toBeNull();
      expect((await auditFor(id)).filter(a => a.action === 'payment_method.updated').length).toBe(2);
    });
    it('409 renaming onto another method name; 422 for code/status/empty; 422 malformed id; 404 unknown', async () => {
      const a = await make('n1'); await make('n2');
      expect((await patch(a, { name: `PM n2 ${tag}` })).json.error.code).toBe('DUPLICATE_PAYMENT_METHOD_NAME');
      for (const body of [{}, { code: 'new_code' }, { isActive: false }, { status: 'inactive' }]) expect((await patch(a, body)).status, JSON.stringify(body)).toBe(422);
      expect((await patch('not-a-uuid', { name: 'Valid' })).status).toBe(422);
      const missing = await patch(randomUUID(), { name: 'Valid' });
      expect([missing.status, missing.json.error.code]).toEqual([404, 'RESOURCE_NOT_FOUND']);
      expect((await patch(a, { name: 'Valid' }, tokens['nobody'])).status).toBe(403);
    });
  });

  describe('PAY-04 / PAY-05 lifecycle and history', () => {
    it('deactivate then reactivate the same row; repeats are 409; audit rows written', async () => {
      const id = await make('life');
      const off = await deactivate(id);
      expect([off.status, off.json.data.isActive]).toEqual([200, false]);
      expect(off.json.data.deactivatedAt).toBeTruthy();
      expect((await deactivate(id)).json.error.code).toBe('PAYMENT_METHOD_ALREADY_INACTIVE');
      const on = await reactivate(id);
      expect([on.status, on.json.data.isActive]).toEqual([200, true]);
      expect((await reactivate(id)).json.error.code).toBe('PAYMENT_METHOD_ALREADY_ACTIVE');
      expect((await auditFor(id)).map(a => a.action).sort()).toEqual(['payment_method.created', 'payment_method.deactivated', 'payment_method.reactivated']);
      expect(await db.orm.public.PaymentMethod.where({ id }).first()).not.toBeNull();
    });
    it('404 unknown, 422 malformed id, 403 without permission', async () => {
      expect((await deactivate(randomUUID())).status).toBe(404);
      expect((await reactivate(randomUUID())).status).toBe(404);
      expect((await deactivate('x')).status).toBe(422);
      expect((await deactivate(randomUUID(), tokens['nobody'])).status).toBe(403);
    });
    it('history survives deactivation; new transactions cannot use an inactive method', async () => {
      const id = await make('hist2');
      const txn = await db.orm.public.Transaction.create({
        referenceNo: `PMH-${randomUUID().slice(0, 16)}`, type: 'income', status: 'completed', quantity: '1', discountAmount: '0.00', total: '5.00', unitPrice: '5.00', subtotal: '5.00',
        occurredAt: new Date('2015-01-03T06:00:00Z'), paymentMethodId: id, recordedById: ids['admin'],
      } as never);
      await deactivate(id);
      const detail = await call(txnDetailGet as THandler, `/api/transactions/${txn.id}`, 'GET', undefined, undefined, { transactionId: txn.id });
      expect(detail.json.data.paymentMethod).toMatchObject({ id });
      await expect(validatePaymentMethod(db, id, true)).rejects.toMatchObject({ status: 422 });
      await expect(validatePaymentMethod(db, id, false)).resolves.toBeUndefined();
    });
  });
});
