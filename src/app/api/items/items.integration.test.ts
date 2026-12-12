import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { POST as deactivate } from './[itemId]/deactivate/route';
import { POST as reactivate } from './[itemId]/reactivate/route';
import { DELETE as remove, GET as detail, PATCH as patch } from './[itemId]/route';
import { GET as list, POST as create } from './route';

// Integration: real database + real JWT sessions. Skips unless the DB name ends with "_test".
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('items', databaseUrl, describe);

interface IResult {
  readonly status: number;
  readonly json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(
  handler: THandler,
  method: string,
  options: { token?: string; body?: unknown; query?: string; params?: Record<string, string> },
): Promise<IResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  const req = new NextRequest(`http://localhost/api/items${options.query ?? ''}`, {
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

SUITE('Items API (ITM-01..06)', () => {
  const tag = randomUUID().slice(0, 6);
  const n = (label: string): string => `${label} ${tag}`;
  let admin = '';
  let adminId = '';
  let staff = '';
  let income = { id: '' };
  let otherIncome = { id: '' };
  let sub = { id: '' };
  let otherSub = { id: '' };
  let paymentMethodId = '';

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

  const body = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    name: n('Item'), itemType: 'service', categoryId: income.id, defaultPrice: '15.00', ...over,
  });
  const post = (b: unknown, token = admin): Promise<IResult> => call(create as THandler, 'POST', { token, body: b });
  const get = (id: string, token = admin): Promise<IResult> =>
    call(detail as THandler, 'GET', { token, params: { itemId: id } });
  const edit = (id: string, b: unknown, token = admin): Promise<IResult> =>
    call(patch as THandler, 'PATCH', { token, body: b, params: { itemId: id } });
  const off = (id: string, token = admin): Promise<IResult> =>
    call(deactivate as THandler, 'POST', { token, params: { itemId: id } });
  const on = (id: string, token = admin): Promise<IResult> =>
    call(reactivate as THandler, 'POST', { token, params: { itemId: id } });
  const del = (id: string, token = admin): Promise<IResult> =>
    call(remove as THandler, 'DELETE', { token, params: { itemId: id } });
  const search = (query: string, token = admin): Promise<IResult> =>
    call(list as THandler, 'GET', { token, query });
  const make = async (label: string, over: Record<string, unknown> = {}): Promise<any> => // eslint-disable-line @typescript-eslint/no-explicit-any
    (await post(body({ name: n(label), ...over }))).json.data;

  beforeAll(async () => {
    [admin, adminId] = await makeUser('Admin');
    [staff] = await makeUser('Staff');
    const orm = db.orm.public;
    income = await orm.Category.create({ name: n('ItemsInc'), sortOrder: 1 });
    otherIncome = await orm.Category.create({ name: n('ItemsInc2'), sortOrder: 2 });
    sub = await orm.Subcategory.create({ categoryId: income.id, name: n('SubA'), sortOrder: 1 });
    otherSub = await orm.Subcategory.create({ categoryId: otherIncome.id, name: n('SubB'), sortOrder: 1 });
    paymentMethodId = (await orm.PaymentMethod.create({ name: n('PM'), code: `pm_${tag.replace(/[^a-z0-9]/gi, '').toLowerCase()}` })).id;
  });

  describe('authorization', () => {
    it('401 without a token, 401 for a garbage token, 403 for staff on manage endpoints', async () => {
      expect((await call(list as THandler, 'GET', {})).status).toBe(401);
      expect((await call(list as THandler, 'GET', { token: 'garbage' })).status).toBe(401);
      expect((await post(body(), staff)).status).toBe(403);
      const id = (await make('AuthItem')).id;
      expect((await edit(id, { name: n('X') }, staff)).status).toBe(403);
      expect((await off(id, staff)).json.error.code).toBe('PERMISSION_DENIED');
      expect((await on(id, staff)).status).toBe(403);
      expect((await del(id, staff)).status).toBe(403);
    });
    it('lets staff list and read', async () => {
      const id = (await make('StaffReads')).id;
      expect((await search('', staff)).status).toBe(200);
      expect((await get(id, staff)).status).toBe(200);
    });
  });

  describe('ITM-02 create', () => {
    it('creates a service with a subcategory; status active, audit written, createdBy set', async () => {
      const res = await post(body({ name: `  ${n('Color Print')}  `, subcategoryId: sub.id }));
      expect(res.status).toBe(201);
      expect(res.json.data).toMatchObject({
        name: n('Color Print'), itemType: 'service', defaultPrice: '15.00', status: 'active',
        category: { id: income.id }, subcategory: { id: sub.id, name: n('SubA') },
      });
      expect(res.json.data).not.toHaveProperty('standardCost');
      const row = await db.orm.public.Item.where({ id: res.json.data.id }).first();
      expect(row?.createdById).toBe(adminId);
      const audit = await db.orm.public.AuditLog.where({ entityId: res.json.data.id }).all();
      expect(audit.map(a => a.action)).toEqual(['item.created']);
      expect(audit[0]?.requestId).toBeTruthy();
    });
    it('creates a product without a subcategory, normalising the price', async () => {
      const res = await post(body({ name: n('Pen'), itemType: 'product', defaultPrice: '2.5' }));
      expect(res.status).toBe(201);
      expect(res.json.data).toMatchObject({ itemType: 'product', subcategory: null, defaultPrice: '2.50' });
    });
    it('rejects bad input with 422 VALIDATION_FAILED', async () => {
      for (const over of [
        { name: undefined }, { name: 'a' }, { name: 'x'.repeat(101) }, { name: '   ' },
        { itemType: 'gadget' }, { categoryId: undefined }, { categoryId: 'nope' },
        { defaultPrice: '-1.00' }, { defaultPrice: 'abc' }, { defaultPrice: '1.234' }, { defaultPrice: 15 },
        { defaultPrice: undefined },
        { status: 'inactive' }, { id: randomUUID() }, { businessId: randomUUID() }, { createdBy: adminId },
        { standardCost: '6.00' },
      ]) {
        const res = await post(body({ name: n('Bad'), ...over }));
        expect(res.status, JSON.stringify(over)).toBe(422);
        expect(res.json.error.code).toBe('VALIDATION_FAILED');
      }
      expect((await post({})).status).toBe(422);
    });
    it('rejects duplicate names case-insensitively (409 ITEM_NAME_TAKEN)', async () => {
      await make('Dup');
      for (const name of [n('Dup'), n('DUP').toUpperCase(), `  ${n('dup')} `]) {
        const res = await post(body({ name }));
        expect(res.status).toBe(409);
        expect(res.json.error.code).toBe('ITEM_NAME_TAKEN');
      }
    });
    it('maps a lost race on the unique index to ITEM_NAME_TAKEN: exactly one of N concurrent creates wins', async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => post(body({ name: n('Race') }))));
      expect(results.filter(r => r.status === 201)).toHaveLength(1);
      expect(results.filter(r => r.status === 409).every(r => r.json.error.code === 'ITEM_NAME_TAKEN')).toBe(true);
      expect(results.every(r => r.status === 201 || r.status === 409)).toBe(true);
    });
    it('validates category and subcategory', async () => {
      const missing = await post(body({ name: n('C1'), categoryId: randomUUID() }));
      expect([missing.status, missing.json.error.code]).toEqual([404, 'CATEGORY_NOT_FOUND']);
      const dead = await db.orm.public.Category.create({ name: n('Dead'), sortOrder: 9, status: 'inactive' });
      const inactive = await post(body({ name: n('C3'), categoryId: dead.id }));
      expect([inactive.status, inactive.json.error.code]).toEqual([409, 'CATEGORY_INACTIVE']);
      const noSub = await post(body({ name: n('S1'), subcategoryId: randomUUID() }));
      expect([noSub.status, noSub.json.error.code]).toEqual([404, 'SUBCATEGORY_NOT_FOUND']);
      const wrong = await post(body({ name: n('S2'), subcategoryId: otherSub.id }));
      expect([wrong.status, wrong.json.error.code]).toEqual([422, 'SUBCATEGORY_CATEGORY_MISMATCH']);
      const deadSub = await db.orm.public.Subcategory.create({ categoryId: income.id, name: n('DeadSub'), sortOrder: 5, status: 'inactive' });
      const inactiveSub = await post(body({ name: n('S3'), subcategoryId: deadSub.id }));
      expect([inactiveSub.status, inactiveSub.json.error.code]).toEqual([409, 'SUBCATEGORY_INACTIVE']);
      // Nothing was persisted by the failed attempts.
      expect(await db.orm.public.Item.where({ name: n('S3') }).first()).toBeNull();
    });
  });

  describe('ITM-03 detail', () => {
    it('returns an item (also inactive), 404 for unknown, 422 for a malformed id', async () => {
      const item = await make('Detail', { subcategoryId: sub.id });
      const shown = (await get(item.id)).json.data;
      expect(shown).toMatchObject({ id: item.id, subcategory: { id: sub.id } });
      expect(shown.allowedActions).toEqual(['edit', 'deactivate', 'delete']);
      await off(item.id);
      const inactive = await get(item.id);
      expect([inactive.status, inactive.json.data.status]).toEqual([200, 'inactive']);
      const missing = await get(randomUUID());
      expect([missing.status, missing.json.error.code]).toEqual([404, 'ITEM_NOT_FOUND']);
      expect((await get('nope')).status).toBe(422);
      expect((await call(detail as THandler, 'GET', { params: { itemId: item.id } })).status).toBe(401);
    });
  });

  describe('ITM-01 list', () => {
    let a: any, c: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const key = `Lst${tag}`;
    const L = (label: string): string => `${key} ${label}`;
    const q = `&search=${encodeURIComponent(key)}`;
    beforeAll(async () => {
      a = (await post(body({ name: L('Alpha'), itemType: 'product', defaultPrice: '30.00', subcategoryId: sub.id }))).json.data;
      await post(body({ name: L('Bravo'), itemType: 'service', defaultPrice: '10.00' }));
      c = (await post(body({ name: L('Charlie'), itemType: 'service', defaultPrice: '20.00', categoryId: otherIncome.id }))).json.data;
      await off(c.id);
    });
    const names = (r: IResult): string[] => r.json.data.map((i: { name: string }) => i.name);
    it('defaults to active and supports status=all|inactive', async () => {
      const def = await search(`?limit=100${q}`);
      expect(names(def)).toEqual([L('Alpha'), L('Bravo')].filter(x => names(def).includes(x)));
      expect(names(def)).not.toContain(L('Charlie'));
      expect(names(await search(`?status=all&limit=100${q}`))).toContain(L('Charlie'));
      expect(names(await search(`?status=inactive&limit=100${q}`))).toEqual([L('Charlie')]);
    });
    it('filters by type, category, subcategory and search', async () => {
      expect(names(await search(`?itemType=product&limit=100${q}`))).toEqual([L('Alpha')]);
      expect(names(await search(`?itemType=service&limit=100${q}`))).toEqual([L('Bravo')]);
      expect(names(await search(`?categoryId=${otherIncome.id}&status=all${q}`))).toEqual([L('Charlie')]);
      expect(names(await search(`?subcategoryId=${sub.id}&status=all${q}`))).toEqual([L('Alpha')]);
      expect(names(await search(`?search=${encodeURIComponent(L('bra'))}`))).toEqual([L('Bravo')]);
      expect(names(await search('?search=%25%25'))).toEqual([]); // wildcards are literal
    });
    it('sorts by name and defaultPrice, in both directions', async () => {
      const byPrice = await search(`?sortBy=defaultPrice&sortOrder=asc&status=all&limit=100${q}`);
      expect(names(byPrice)).toEqual([L('Bravo'), L('Charlie'), L('Alpha')]);
      expect(names(await search(`?sortBy=defaultPrice&sortOrder=desc&status=all&limit=100${q}`)))
        .toEqual([L('Alpha'), L('Charlie'), L('Bravo')]);
      expect(names(await search(`?sortBy=name&sortOrder=desc&status=all&limit=100${q}`))[0]).toBe(L('Charlie'));
    });
    it('paginates with total metadata', async () => {
      const res = await search(`?status=all&limit=2&page=2&sortBy=name${q}`);
      expect(res.json.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2, hasNextPage: false });
      expect(res.json.data).toHaveLength(1);
      expect(res.json.meta.requestId).toBeTruthy();
      expect(res.json.meta.appliedFilters).toMatchObject({ status: 'all', itemType: null, categoryId: null });
      expect(res.json.meta).not.toHaveProperty('status');
    });
    it('rejects invalid query values with 400', async () => {
      for (const query of ['?categoryId=nope', '?status=deleted', '?itemType=x', '?limit=0', '?limit=101',
        '?page=0', '?sortBy=cost', '?sortOrder=up', '?search=a']) {
        const res = await search(query);
        expect(res.status, query).toBe(400);
        expect(res.json.error.details.length).toBeGreaterThan(0);
      }
      expect((await search('?bogus=1')).status).toBe(200); // unknown params are ignored
    });
    it('returns the item-picker shape', async () => {
      const res = await search(`?status=active&categoryId=${income.id}&search=${encodeURIComponent(L('Alp'))}&limit=20`);
      expect(res.json.data[0]).toMatchObject({
        id: a.id, itemType: 'product', category: { id: income.id, name: n('ItemsInc') },
        subcategory: { id: sub.id }, defaultPrice: '30.00', status: 'active',
      });
    });
  });

  describe('ITM-04 edit', () => {
    it('renames, retypes and reprices; writes old/new values to the audit log; sets updatedBy', async () => {
      const item = await make('Edit1');
      const res = await edit(item.id, { name: n('Edit1 Premium'), itemType: 'product', defaultPrice: '18' });
      expect(res.status).toBe(200);
      expect(res.json.data).toMatchObject({ name: n('Edit1 Premium'), itemType: 'product', defaultPrice: '18.00' });
      const audit = await db.orm.public.AuditLog.where({ entityId: item.id, action: 'item.updated' }).first();
      expect(audit?.changes).toMatchObject({
        name: { old: n('Edit1'), new: n('Edit1 Premium') },
        defaultPrice: { old: '15.00', new: '18.00' },
      });
      expect((await db.orm.public.Item.where({ id: item.id }).first())?.updatedById).toBe(adminId);
    });
    it('does not change past transaction prices', async () => {
      const item = await make('Hist');
      const txn = await db.orm.public.Transaction.create({
        referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: new Date(),
        categoryId: income.id, itemId: item.id, unitPrice: '15.00', subtotal: '15.00', total: '15.00',
        paymentMethodId, recordedById: adminId,
      } as never);
      expect((await edit(item.id, { defaultPrice: '99.00', name: n('Hist renamed') })).status).toBe(200);
      const after = await db.orm.public.Transaction.where({ id: txn.id }).first();
      expect([after?.unitPrice, after?.total, after?.itemId]).toEqual(['15.00', '15.00', item.id]);
      // Deactivation keeps the reference too.
      expect((await off(item.id)).status).toBe(200);
      expect((await db.orm.public.Transaction.where({ id: txn.id }).first())?.itemId).toBe(item.id);
    });
    it('changes and clears the subcategory; handles category moves', async () => {
      const item = await make('Move', { subcategoryId: sub.id });
      const cleared = await edit(item.id, { subcategoryId: null });
      expect(cleared.json.data.subcategory).toBeNull();
      expect((await edit(item.id, { subcategoryId: sub.id })).json.data.subcategory.id).toBe(sub.id);
      // Moving category while keeping the old subcategory is refused ...
      const keep = await edit(item.id, { categoryId: otherIncome.id });
      expect([keep.status, keep.json.error.code]).toEqual([422, 'SUBCATEGORY_CATEGORY_MISMATCH']);
      // ... unless the pair is fixed in the same request.
      const moved = await edit(item.id, { categoryId: otherIncome.id, subcategoryId: otherSub.id });
      expect(moved.json.data).toMatchObject({ category: { id: otherIncome.id }, subcategory: { id: otherSub.id } });
      const movedClear = await edit(item.id, { categoryId: income.id, subcategoryId: null });
      expect(movedClear.json.data).toMatchObject({ category: { id: income.id }, subcategory: null });
    });
    it('rejects invalid edits', async () => {
      const item = await make('EditBad');
      const other = await make('EditOther');
      expect((await edit(item.id, {})).status).toBe(422);
      expect((await edit(item.id, { status: 'inactive' })).status).toBe(422);
      expect((await edit(item.id, { standardCost: '1.00' })).status).toBe(422);
      expect((await edit(item.id, { defaultPrice: '-5' })).status).toBe(422);
      const dup = await edit(item.id, { name: other.name.toUpperCase() });
      expect([dup.status, dup.json.error.code]).toEqual([409, 'ITEM_NAME_TAKEN']);
      const wrong = await edit(item.id, { subcategoryId: otherSub.id });
      expect([wrong.status, wrong.json.error.code]).toEqual([422, 'SUBCATEGORY_CATEGORY_MISMATCH']);
      const ghost = await edit(item.id, { categoryId: randomUUID() });
      expect([ghost.status, ghost.json.error.code]).toEqual([404, 'CATEGORY_NOT_FOUND']);
      const missing = await edit(randomUUID(), { name: n('Ghost') });
      expect([missing.status, missing.json.error.code]).toEqual([404, 'ITEM_NOT_FOUND']);
      const dead = await db.orm.public.Category.create({ name: n('DeadEdit'), sortOrder: 8, status: 'inactive' });
      expect((await edit(item.id, { categoryId: dead.id })).json.error.code).toBe('CATEGORY_INACTIVE');
      // Renaming to the same name with different case is allowed for the same item.
      expect((await edit(item.id, { name: item.name.toUpperCase() })).status).toBe(200);
    });
    it('refuses to edit an inactive item (implementation choice)', async () => {
      const item = await make('EditInactive');
      await off(item.id);
      const res = await edit(item.id, { name: n('Nope') });
      expect([res.status, res.json.error.code]).toEqual([409, 'ITEM_INACTIVE']);
    });
    it('is a no-op (no audit row, same updatedAt) when nothing actually changes', async () => {
      const item = await make('Noop');
      const res = await edit(item.id, { name: item.name, defaultPrice: '15.00' });
      expect(res.json.data.updatedAt).toBe(item.updatedAt);
      expect(await db.orm.public.AuditLog.where({ entityId: item.id, action: 'item.updated' }).first()).toBeNull();
    });
  });

  describe('ITM-07 delete', () => {
    it('deletes an unused item, audits it, and 404s afterwards', async () => {
      const item = await make('Del');
      const res = await del(item.id);
      expect([res.status, res.json.data.id]).toEqual([200, item.id]);
      const audit = await db.orm.public.AuditLog
        .where({ entityId: item.id, action: 'item.deleted' }).first();
      expect(audit?.userId).toBe(adminId);
      expect((await get(item.id)).status).toBe(404);
      expect((await del(item.id)).status).toBe(404);
    });
    it('refuses an item that a transaction references (409 ITEM_IN_USE) and keeps it', async () => {
      const item = await make('DelUsed');
      await db.orm.public.Transaction.create({
        referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: new Date(),
        categoryId: income.id, itemId: item.id, unitPrice: '5.00', subtotal: '5.00', total: '5.00',
        paymentMethodId, recordedById: adminId,
      } as never);
      const res = await del(item.id);
      expect([res.status, res.json.error.code]).toEqual([409, 'ITEM_IN_USE']);
      expect((await get(item.id)).status).toBe(200);
    });
    it('403s without item:delete and keeps the item and its audit trail', async () => {
      const item = await make('DelDenied');
      expect((await del(item.id, staff)).status).toBe(403);
      expect((await get(item.id)).status).toBe(200);
      const audit = await db.orm.public.AuditLog
        .where({ entityId: item.id, action: 'item.deleted' }).first();
      expect(audit).toBeNull();
    });
  });

  describe('ITM-05 / ITM-06 deactivate and reactivate', () => {
    it('deactivates without deleting; hidden from the default list, present for status=all', async () => {
      const item = await make('Toggle');
      const res = await off(item.id);
      expect([res.status, res.json.data.status]).toEqual([200, 'inactive']);
      expect((await db.orm.public.Item.where({ id: item.id }).first())?.status).toBe('inactive');
      const q = `&search=${encodeURIComponent(n('Toggle'))}`;
      expect((await search(`?${q}`)).json.data).toHaveLength(0);
      expect((await search(`?status=all${q}`)).json.data).toHaveLength(1);
      const again = await off(item.id);
      expect([again.status, again.json.error.code]).toEqual([409, 'ITEM_ALREADY_INACTIVE']);
      expect((await off(randomUUID())).json.error.code).toBe('ITEM_NOT_FOUND');
      expect((await off('nope')).status).toBe(422);
    });
    it('reactivates and records both audit events with old/new status', async () => {
      const item = await make('Toggle2');
      await off(item.id);
      const res = await on(item.id);
      expect([res.status, res.json.data.status]).toEqual([200, 'active']);
      const again = await on(item.id);
      expect([again.status, again.json.error.code]).toEqual([409, 'ITEM_ALREADY_ACTIVE']);
      const actions = (await db.orm.public.AuditLog.where({ entityId: item.id }).all()).map(a => a.action).sort();
      expect(actions).toEqual(['item.created', 'item.deactivated', 'item.reactivated']);
      const q = `&search=${encodeURIComponent(n('Toggle2'))}`;
      expect((await search(`?${q}`)).json.data).toHaveLength(1);
    });
    it('refuses to reactivate under an inactive category, or an inactive subcategory', async () => {
      const cat = await db.orm.public.Category.create({ name: n('Tmp cat'), sortOrder: 20 });
      const tmpSub = await db.orm.public.Subcategory.create({ categoryId: cat.id, name: n('Tmp sub'), sortOrder: 1 });
      const item = await make('React', { categoryId: cat.id, subcategoryId: tmpSub.id });
      await off(item.id);

      await db.orm.public.Subcategory.where({ id: tmpSub.id }).update({ status: 'inactive' });
      const subBlocked = await on(item.id);
      expect([subBlocked.status, subBlocked.json.error.code]).toEqual([409, 'SUBCATEGORY_INACTIVE']);
      await db.orm.public.Subcategory.where({ id: tmpSub.id }).update({ status: 'active' });

      await db.orm.public.Category.where({ id: cat.id }).update({ status: 'inactive' });
      const catBlocked = await on(item.id);
      expect([catBlocked.status, catBlocked.json.error.code]).toEqual([409, 'CATEGORY_INACTIVE']);
      await db.orm.public.Category.where({ id: cat.id }).update({ status: 'active' });
      expect((await on(item.id)).status).toBe(200);
    });
  });

  describe('referential integrity', () => {
    it('never deletes: the category FK is RESTRICT', async () => {
      const cat = await db.orm.public.Category.create({ name: n('Restrict'), sortOrder: 30 });
      await make('Held', { categoryId: cat.id });
      await expect(db.orm.public.Category.where({ id: cat.id }).delete()).rejects.toBeTruthy();
      expect(await db.orm.public.Item.where({ categoryId: cat.id }).first()).not.toBeNull();
    });
    it('stores no business_id / exposes no standardCost', async () => {
      const item = await make('Shape');
      expect(Object.keys(item).sort()).toEqual(
        ['category', 'createdAt', 'defaultPrice', 'id', 'itemType', 'name', 'status', 'subcategory', 'updatedAt'],
      );
    });
  });
});
