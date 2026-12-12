import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { GET as lookupsGet } from '../lookups/route';
import { DELETE as subDelete, PATCH as subPatch } from '../subcategories/[subcategoryId]/route';
import { POST as subDeactivate } from '../subcategories/[subcategoryId]/deactivate/route';
import { POST as subReactivate } from '../subcategories/[subcategoryId]/reactivate/route';
import { POST as subCreate } from './[categoryId]/subcategories/route';
import { POST as catDeactivate } from './[categoryId]/deactivate/route';
import { POST as catReactivate } from './[categoryId]/reactivate/route';
import { DELETE as catDelete, GET as catDetail, PATCH as catPatch } from './[categoryId]/route';
import { GET as catList, POST as catCreate } from './route';

// Integration: real database + real JWT sessions. Requires a MIGRATED and SEEDED *test*
// database (npm run seed). Refuses to run against a database whose URL lacks "test".
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('categories', databaseUrl, describe);

interface IResult {
  readonly status: number;
  readonly json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly headers: Headers;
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
  const text = await res.clone().text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, headers: res.headers };
}

SUITE('Categories and subcategories API (CAT-01..06, SUB-01..04, lookups)', () => {
  const tag = randomUUID().slice(0, 6);
  const n = (label: string): string => `${label} ${tag}`;
  let admin = '';
  let adminId = '';
  let staff = '';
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

  const createCat = (body: unknown, token = admin): Promise<IResult> =>
    call(catCreate as THandler, 'POST', { token, body });
  const getCat = (id: string, token = admin): Promise<IResult> =>
    call(catDetail as THandler, 'GET', { token, params: { categoryId: id } });
  const patchCat = (id: string, body: unknown, token = admin): Promise<IResult> =>
    call(catPatch as THandler, 'PATCH', { token, body, params: { categoryId: id } });
  const deactivateCat = (id: string): Promise<IResult> =>
    call(catDeactivate as THandler, 'POST', { token: admin, params: { categoryId: id } });
  const reactivateCat = (id: string): Promise<IResult> =>
    call(catReactivate as THandler, 'POST', { token: admin, params: { categoryId: id } });
  const createSub = (categoryId: string, body: unknown): Promise<IResult> =>
    call(subCreate as THandler, 'POST', { token: admin, body, params: { categoryId } });
  const patchSub = (id: string, body: unknown): Promise<IResult> =>
    call(subPatch as THandler, 'PATCH', { token: admin, body, params: { subcategoryId: id } });
  const deactivateSub = (id: string): Promise<IResult> =>
    call(subDeactivate as THandler, 'POST', { token: admin, params: { subcategoryId: id } });
  const reactivateSub = (id: string): Promise<IResult> =>
    call(subReactivate as THandler, 'POST', { token: admin, params: { subcategoryId: id } });
  const deleteCat = (id: string, token = admin): Promise<IResult> =>
    call(catDelete as THandler, 'DELETE', { token, params: { categoryId: id } });
  const deleteSub = (id: string, token = admin): Promise<IResult> =>
    call(subDelete as THandler, 'DELETE', { token, params: { subcategoryId: id } });
  const list = (query = '', token = admin): Promise<IResult> =>
    call(catList as THandler, 'GET', { token, query });
  const lookups = (token = admin, headers?: Record<string, string>): Promise<IResult> =>
    call(lookupsGet as THandler, 'GET', { token, headers });
  const lookupIds = (result: IResult): string[] =>
    result.json.data.categories.map((c: { id: string }) => c.id);

  beforeAll(async () => {
    [admin, adminId] = await makeUser('Admin');
    [staff] = await makeUser('Staff');
    const method = await db.orm.public.PaymentMethod.create({ name: n('PM'), code: `pm_${tag.replace(/[^a-z0-9]/gi, '').toLowerCase()}` });
    paymentMethodId = method.id;
  });

  describe('authorization', () => {
    it('rejects a missing token (401) and a user without the category permission (403)', async () => {
      expect((await call(catList as THandler, 'GET', {})).status).toBe(401);
      const denied = await list('', staff);
      expect(denied.status).toBe(403);
      expect(denied.json.error.code).toBe('PERMISSION_DENIED');
      expect((await createCat({ name: 'Nope' }, staff)).status).toBe(403);
    });
    it('lets any authenticated user read lookups', async () => {
      expect((await lookups(staff)).status).toBe(200);
      expect((await lookups('')).status).toBe(401);
    });
  });

  describe('CAT-02 create', () => {
    it('creates categories, defaulting sortOrder and status', async () => {
      const income = await createCat({ name: `  ${n('Income A')}  ` });
      expect(income.status).toBe(201);
      expect(income.json.success).toBe(true);
      expect(income.json.data).toMatchObject({
        name: n('Income A'), status: 'active', subcategories: [],
      });
      expect(income.json.data.sortOrder).toBeGreaterThanOrEqual(1);
      expect(income.json.meta.requestId).toBeTruthy();
      const expense = await createCat({ name: n('Expense A'), sortOrder: 3 });
      expect(expense.status).toBe(201);
      expect(expense.json.data.sortOrder).toBe(3);
    });
    it('creates the category and its subcategories together, in the order given', async () => {
      const created = await createCat({
        name: n('Printing'), subcategories: [n('Colour print'), n('B&W print')],
      });
      expect(created.status).toBe(201);
      expect(created.json.data.subcategories.map((s: { name: string; sortOrder: number }) => [s.name, s.sortOrder]))
        .toEqual([[n('Colour print'), 1], [n('B&W print'), 2]]);
      const detail = await getCat(created.json.data.id);
      expect(detail.json.data.usage.activeSubcategoryCount).toBe(2);
    });
    it('creates nothing when the category name is taken', async () => {
      await createCat({ name: n('Atomic') });
      const sub = n('Atomic sub');
      const dup = await createCat({ name: n('Atomic'), subcategories: [sub] });
      expect(dup.status).toBe(409);
      expect(await db.orm.public.Subcategory.where({ name: sub }).first()).toBeNull();
    });
    it('records the creator and an audit row', async () => {
      const created = await createCat({ name: n('Audited') });
      const row = await db.orm.public.Category.where({ id: created.json.data.id }).first();
      expect(row?.createdById).toBe(adminId);
      const audit = await db.orm.public.AuditLog
        .where({ entityId: created.json.data.id, action: 'category.created' }).first();
      expect(audit?.userId).toBe(adminId);
      expect(audit?.entityType).toBe('category');
      expect(audit?.requestId).toBe(created.json.meta.requestId);
    });
    it('rejects invalid input with 422 and field details', async () => {
      for (const body of [
        { subcategories: ['Colour'] },
        { name: 'A' },
        { name: 'x'.repeat(61) },
        { name: 'Valid name', kind: 'income' },
        { name: 'Valid name', subcategories: ['Colour', 'colour'] },
        { name: 'Valid name', subcategories: ['x'] },
        { name: 'Valid name', subcategories: 'Colour' },
        { name: 'Valid name', status: 'inactive' },
        { name: 'Valid name', id: randomUUID() },
        { name: 'Valid name', businessId: randomUUID() },
      ]) {
        const res = await createCat(body);
        expect(res.status, JSON.stringify(body)).toBe(422);
        expect(res.json.error.code).toBe('VALIDATION_FAILED');
        expect(res.json.error.details.length).toBeGreaterThan(0);
      }
    });
    it('rejects a duplicate name in any casing', async () => {
      await createCat({ name: n('Dup') });
      const dup = await createCat({ name: n('DUP').toUpperCase() });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('CATEGORY_NAME_TAKEN');
    });
    it('lets exactly one of N concurrent duplicate creates win', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => createCat({ name: n('Race') })),
      );
      expect(results.filter(r => r.status === 201)).toHaveLength(1);
      expect(results.filter(r => r.status === 409).every(r => r.json.error.code === 'CATEGORY_NAME_TAKEN')).toBe(true);
      expect(results.every(r => r.status === 201 || r.status === 409)).toBe(true);
    });
  });

  describe('SUB-01 create subcategory', () => {
    it('creates under an active parent with categoryId from the path', async () => {
      const cat = (await createCat({ name: n('Parent S') })).json.data;
      const sub = await createSub(cat.id, { name: n('Child 1') });
      expect(sub.status).toBe(201);
      expect(sub.json.data).toMatchObject({
        categoryId: cat.id, name: n('Child 1'), status: 'active', sortOrder: 1,
      });
      const second = await createSub(cat.id, { name: n('Child 2') });
      expect(second.json.data.sortOrder).toBe(2);
      const row = await db.orm.public.Subcategory.where({ id: sub.json.data.id }).first();
      expect(row?.createdById).toBe(adminId);
    });
    it('rejects bad input, duplicates, unknown and inactive parents', async () => {
      const cat = (await createCat({ name: n('Parent S2') })).json.data;
      await createSub(cat.id, { name: n('Card') });
      expect((await createSub(cat.id, {})).status).toBe(422);
      expect((await createSub(cat.id, { name: 'x' })).status).toBe(422);
      expect((await createSub(cat.id, { name: n('Other'), categoryId: randomUUID() })).status).toBe(422);
      expect((await createSub(cat.id, { name: n('Other'), status: 'inactive' })).status).toBe(422);
      const dup = await createSub(cat.id, { name: n('CARD') });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('SUBCATEGORY_NAME_TAKEN');
      const unknown = await createSub(randomUUID(), { name: n('Orphan') });
      expect(unknown.status).toBe(404);
      expect(unknown.json.error.code).toBe('CATEGORY_NOT_FOUND');
      expect((await createSub('not-a-uuid', { name: n('Orphan') })).status).toBe(422);
      await deactivateCat(cat.id);
      const inactive = await createSub(cat.id, { name: n('Late') });
      expect(inactive.status).toBe(409);
      expect(inactive.json.error.code).toBe('CATEGORY_INACTIVE');
    });
    it('lets exactly one of N concurrent duplicate creates win', async () => {
      const cat = (await createCat({ name: n('Parent Race') })).json.data;
      const results = await Promise.all(
        Array.from({ length: 6 }, () => createSub(cat.id, { name: n('RaceSub') })),
      );
      expect(results.filter(r => r.status === 201)).toHaveLength(1);
      expect(results.filter(r => r.status !== 201).every(r => r.json.error.code === 'SUBCATEGORY_NAME_TAKEN')).toBe(true);
    });
  });

  describe('CAT-01 list', () => {
    let incomeId = '';
    beforeAll(async () => {
      const income = (await createCat({ name: n('Listing'), sortOrder: 9000 })).json.data;
      incomeId = income.id;
      await createSub(income.id, { name: n('Zeta sub'), sortOrder: 2 });
      await createSub(income.id, { name: n('Alpha sub'), sortOrder: 1 });
      await createCat({ name: n('Listing Exp'), sortOrder: 9001 });
      const off = (await createCat({ name: n('Listing Off'), sortOrder: 9002 })).json.data;
      await deactivateCat(off.id);
    });

    it('returns nested, sorted lists of active records by default; status=all adds inactive ones', async () => {
      const res = await list(`?status=all&search=${encodeURIComponent(tag)}`);
      expect(res.status).toBe(200);
      const names = res.json.data.map((c: { name: string }) => c.name);
      expect(names).toContain(n('Listing Off'));
      const byDefault = await list(`?search=${encodeURIComponent(tag)}`);
      expect(byDefault.json.data.map((c: { name: string }) => c.name)).not.toContain(n('Listing Off'));
      const orders = res.json.data.map((c: { sortOrder: number }) => c.sortOrder);
      expect(orders).toEqual([...orders].sort((a: number, b: number) => a - b));
      const listing = res.json.data.find((c: { id: string }) => c.id === incomeId);
      expect(listing.subcategories.map((s: { name: string }) => s.name)).toEqual([n('Alpha sub'), n('Zeta sub')]);
    });
    it('filters by status', async () => {
      const inactive = await list(`?status=inactive&search=${tag}`);
      expect(inactive.json.data.length).toBeGreaterThan(0);
      expect(inactive.json.data.every((c: { status: string }) => c.status === 'inactive')).toBe(true);
      const active = await list(`?status=active&search=${tag}`);
      expect(active.json.data.every((c: { status: string }) => c.status === 'active')).toBe(true);
      expect((await list(`?status=all&search=${tag}`)).status).toBe(200);
    });
    it('search matches subcategory names and keeps the parent with only matching children', async () => {
      const res = await list(`?status=all&search=${encodeURIComponent(n('Zeta sub'))}`);
      expect(res.json.data).toHaveLength(1);
      expect(res.json.data[0].id).toBe(incomeId);
      expect(res.json.data[0].subcategories.map((s: { name: string }) => s.name)).toEqual([n('Zeta sub')]);
    });
    it('omits subcategories when include is empty', async () => {
      const res = await list(`?include=&search=${tag}`);
      expect(res.json.data[0]).not.toHaveProperty('subcategories');
    });
    it('ignores unknown parameters', async () => {
      expect((await list(`?bogus=1&search=${tag}`)).status).toBe(200);
    });
    it('rejects invalid status, include with 400', async () => {
      for (const query of ['?status=deleted', '?include=items']) {
        const res = await list(query);
        expect(res.status, query).toBe(400);
        expect(res.json.error.code).toBe('BAD_REQUEST');
      }
    });
  });

  describe('CAT-03 detail and usage', () => {
    it('reports usage, nested subcategories and null lastUsedAt when unused', async () => {
      const cat = (await createCat({ name: n('Usage') })).json.data;
      await createSub(cat.id, { name: n('U1') });
      const off = (await createSub(cat.id, { name: n('U2') })).json.data;
      await deactivateSub(off.id);
      const res = await getCat(cat.id);
      expect(res.status).toBe(200);
      expect(res.json.data.allowedActions).toEqual(['edit', 'deactivate', 'delete']);
      expect(res.json.data.usage).toEqual({
        transactionCount: 0, itemCount: 0, activeSubcategoryCount: 1, lastUsedAt: null, removable: true,
      });
      expect(res.json.data.subcategories).toHaveLength(2);
    });
    it('counts transactions (incl. under an inactive category), items and lastUsedAt', async () => {
      const cat = (await createCat({ name: n('Usage 2') })).json.data;
      await db.orm.public.Item.create({
        name: n('Used item'), itemType: 'product', categoryId: cat.id,
      });
      const occurredAt = new Date('2026-09-01T10:00:00Z');
      for (const at of [occurredAt, new Date('2026-09-23T10:00:00Z')]) {
        await db.orm.public.Transaction.create({
          referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: at,
          categoryId: cat.id, unitPrice: '10.00', subtotal: '10.00', total: '10.00',
          paymentMethodId, recordedById: adminId,
        } as never);
      }
      await deactivateCat(cat.id);
      const res = await getCat(cat.id);
      expect(res.json.data.status).toBe('inactive');
      expect(res.json.data.usage.transactionCount).toBe(2);
      expect(res.json.data.usage.itemCount).toBe(1);
      expect(res.json.data.usage.lastUsedAt).toBe('2026-09-23T10:00:00.000Z');
    });
    it('404 for unknown and 422 for malformed ids', async () => {
      const unknown = await getCat(randomUUID());
      expect(unknown.status).toBe(404);
      expect(unknown.json.error.code).toBe('CATEGORY_NOT_FOUND');
      expect((await getCat('nope')).status).toBe(422);
    });
  });

  describe('CAT-04 update', () => {
    it('renames and reorders, bumps updatedAt, writes audit rows', async () => {
      const cat = (await createCat({ name: n('Rename me'), sortOrder: 5 })).json.data;
      await new Promise(resolve => setTimeout(resolve, 15));
      const res = await patchCat(cat.id, { name: n('Renamed'), sortOrder: 2 });
      expect(res.status).toBe(200);
      expect(res.json.data).toMatchObject({ name: n('Renamed'), sortOrder: 2 });
      expect(res.json.data).toHaveProperty('subcategories');
      expect(Date.parse(res.json.data.updatedAt)).toBeGreaterThan(Date.parse(cat.updatedAt));
      const actions = (await db.orm.public.AuditLog.where({ entityId: cat.id }).all()).map(a => a.action);
      expect(actions).toEqual(expect.arrayContaining(['category.renamed', 'category.reordered']));
      const row = await db.orm.public.Category.where({ id: cat.id }).first();
      expect(row?.updatedById).toBe(adminId);
    });
    it('rejects empty body, unknown fields, duplicates and unknown ids', async () => {
      const a = (await createCat({ name: n('Patch A') })).json.data;
      const b = (await createCat({ name: n('Patch B') })).json.data;
      expect((await patchCat(a.id, {})).status).toBe(422);
      expect((await patchCat(a.id, { status: 'inactive' })).status).toBe(422);
      expect((await patchCat(a.id, { name: 'x' })).status).toBe(422);
      const dup = await patchCat(a.id, { name: n('PATCH B') });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('CATEGORY_NAME_TAKEN');
      expect((await patchCat(randomUUID(), { name: n('Ghost') })).status).toBe(404);
      // Renaming to its own name with different casing is allowed (same row).
      expect((await patchCat(b.id, { name: n('PATCH B') })).status).toBe(200);
    });
    it('rejects a rename to another category name and the removed kind field', async () => {
      const a = (await createCat({ name: n('Clash A') })).json.data;
      await createCat({ name: n('Clash B') });
      const clash = await patchCat(a.id, { name: n('CLASH b') });
      expect([clash.status, clash.json.error.code]).toEqual([409, 'CATEGORY_NAME_TAKEN']);
      expect((await patchCat(a.id, { kind: 'expense' })).status).toBe(422);
    });
  });

  describe('CAT-05 / CAT-06 deactivate and reactivate (+ lookups)', () => {
    it('deactivates without touching subcategories or history, then reactivates', async () => {
      const cat = (await createCat({ name: n('Toggle') })).json.data;
      const active = (await createSub(cat.id, { name: n('Toggle active sub') })).json.data;
      const off = (await createSub(cat.id, { name: n('Toggle off sub') })).json.data;
      await deactivateSub(off.id);
      await db.orm.public.Transaction.create({
        referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: new Date(),
        categoryId: cat.id, subcategoryId: active.id, unitPrice: '5.00', subtotal: '5.00', total: '5.00',
        paymentMethodId, recordedById: adminId,
      } as never);
      expect(lookupIds(await lookups())).toContain(cat.id);

      const res = await deactivateCat(cat.id);
      expect(res.status).toBe(200);
      expect(res.json.data.status).toBe('inactive');
      const statuses = res.json.data.subcategories.map((s: { status: string }) => s.status).sort();
      expect(statuses).toEqual(['active', 'inactive']);
      expect(lookupIds(await lookups())).not.toContain(cat.id);
      expect((await getCat(cat.id)).json.data.usage.transactionCount).toBe(1);

      const again = await deactivateCat(cat.id);
      expect(again.status).toBe(409);
      expect(again.json.error.code).toBe('CATEGORY_ALREADY_INACTIVE');

      const back = await reactivateCat(cat.id);
      expect(back.status).toBe(200);
      expect(back.json.data.status).toBe('active');
      expect(back.json.data.subcategories.map((s: { status: string }) => s.status).sort()).toEqual(['active', 'inactive']);
      expect(lookupIds(await lookups())).toContain(cat.id);
      const twice = await reactivateCat(cat.id);
      expect(twice.status).toBe(409);
      expect(twice.json.error.code).toBe('CATEGORY_ALREADY_ACTIVE');
      expect((await deactivateCat(randomUUID())).status).toBe(404);
    });
  });

  describe('SUB-02 / SUB-03 / SUB-04', () => {
    it('renames and reorders; refuses moves, status and duplicates', async () => {
      const cat = (await createCat({ name: n('Sub parent') })).json.data;
      const other = (await createCat({ name: n('Sub other') })).json.data;
      const a = (await createSub(cat.id, { name: n('Sub A') })).json.data;
      await createSub(cat.id, { name: n('Sub B') });
      const res = await patchSub(a.id, { name: n('Sub A2'), sortOrder: 7 });
      expect(res.status).toBe(200);
      expect(res.json.data).toMatchObject({ name: n('Sub A2'), sortOrder: 7, categoryId: cat.id });
      expect((await patchSub(a.id, {})).status).toBe(422);
      expect((await patchSub(a.id, { categoryId: other.id })).status).toBe(422);
      expect((await patchSub(a.id, { status: 'inactive' })).status).toBe(422);
      const dup = await patchSub(a.id, { name: n('SUB B') });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('SUBCATEGORY_NAME_TAKEN');
      // The same name is fine under a different category.
      expect((await createSub(other.id, { name: n('Sub A2') })).status).toBe(201);
      const missing = await patchSub(randomUUID(), { name: n('Ghost') });
      expect(missing.status).toBe(404);
      expect(missing.json.error.code).toBe('SUBCATEGORY_NOT_FOUND');
    });
    it('deactivates/reactivates, keeping history and syncing lookups', async () => {
      const cat = (await createCat({ name: n('Sub toggle') })).json.data;
      const sub = (await createSub(cat.id, { name: n('Toggle sub') })).json.data;
      const subIds = async (): Promise<string[]> => {
        const tree = (await lookups()).json.data.categories;
        return tree.find((c: { id: string }) => c.id === cat.id).subcategories.map((s: { id: string }) => s.id);
      };
      expect(await subIds()).toContain(sub.id);
      await db.orm.public.Transaction.create({
        referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: new Date(),
        categoryId: cat.id, subcategoryId: sub.id, unitPrice: '5.00', subtotal: '5.00', total: '5.00',
        paymentMethodId, recordedById: adminId,
      } as never);

      const off = await deactivateSub(sub.id);
      expect(off.status).toBe(200);
      expect(off.json.data.status).toBe('inactive');
      expect(await subIds()).not.toContain(sub.id);
      const row = await db.orm.public.Transaction.where({ subcategoryId: sub.id }).first();
      expect(row).not.toBeNull();
      expect((await deactivateSub(sub.id)).json.error.code).toBe('SUBCATEGORY_ALREADY_INACTIVE');

      // Parent inactive -> cannot reactivate.
      await deactivateCat(cat.id);
      const blocked = await reactivateSub(sub.id);
      expect(blocked.status).toBe(409);
      expect(blocked.json.error.code).toBe('CATEGORY_INACTIVE');
      await reactivateCat(cat.id);

      const on = await reactivateSub(sub.id);
      expect(on.status).toBe(200);
      expect(on.json.data.status).toBe('active');
      expect(await subIds()).toContain(sub.id);
      expect((await reactivateSub(sub.id)).json.error.code).toBe('SUBCATEGORY_ALREADY_ACTIVE');
      expect((await deactivateSub('nope')).status).toBe(422);
    });
  });

  describe('inactive subcategories stay out of the category list', () => {
    it('hides them with status=active and shows them with status=all|inactive', async () => {
      const cat = (await createCat({ name: n('Hide sub'), subcategories: [n('Keep'), n('Hide')] })).json.data;
      const hidden = cat.subcategories.find((x: { name: string }) => x.name === n('Hide'));
      await deactivateSub(hidden.id);
      const names = async (status: string): Promise<string[]> =>
        (await list(`?status=${status}&search=${encodeURIComponent(n('Hide sub'))}`)).json.data
          .find((c: { id: string }) => c.id === cat.id)
          ?.subcategories.map((x: { name: string }) => x.name) ?? [];
      expect(await names('active')).toEqual([n('Keep')]);
      const byDefault = (await list(`?search=${encodeURIComponent(n('Hide sub'))}`)).json.data
        .find((c: { id: string }) => c.id === cat.id);
      expect(byDefault.subcategories.map((x: { name: string }) => x.name)).toEqual([n('Keep')]);
      expect(await names('all')).toEqual([n('Keep'), n('Hide')]);
      await reactivateSub(hidden.id);
      expect(await names('active')).toEqual([n('Keep'), n('Hide')]);
    });
  });

  describe('CAT-07 delete category', () => {
    it('deletes an unused category with its subcategories and writes an audit row', async () => {
      const cat = (await createCat({ name: n('Del me'), subcategories: [n('Del sub 1'), n('Del sub 2')] })).json.data;
      expect((await getCat(cat.id)).json.data.usage.removable).toBe(true);
      const res = await deleteCat(cat.id);
      expect(res.status).toBe(200);
      expect(res.json.data).toEqual({ id: cat.id, name: n('Del me'), deletedSubcategoryCount: 2 });
      expect((await getCat(cat.id)).status).toBe(404);
      expect(await db.orm.public.Subcategory.where({ categoryId: cat.id }).first()).toBeNull();
      expect(lookupIds(await lookups())).not.toContain(cat.id);
      const audit = await db.orm.public.AuditLog.where({ entityId: cat.id, action: 'category.deleted' }).first();
      expect(audit?.userId).toBe(adminId);
      expect((await deleteCat(cat.id)).status).toBe(404);
    });
    it('frees the name for reuse', async () => {
      const cat = (await createCat({ name: n('Reuse') })).json.data;
      await deleteCat(cat.id);
      expect((await createCat({ name: n('Reuse') })).status).toBe(201);
    });
    it('refuses with 409 CATEGORY_IN_USE when a transaction references it, and deactivating still works', async () => {
      const cat = (await createCat({ name: n('Del txn'), subcategories: [n('Del txn sub')] })).json.data;
      await db.orm.public.Transaction.create({
        referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: new Date(),
        categoryId: cat.id, unitPrice: '5.00', subtotal: '5.00', total: '5.00',
        paymentMethodId, recordedById: adminId,
      } as never);
      expect((await getCat(cat.id)).json.data.usage.removable).toBe(false);
      const res = await deleteCat(cat.id);
      expect([res.status, res.json.error.code]).toEqual([409, 'CATEGORY_IN_USE']);
      expect((await getCat(cat.id)).json.data.subcategories).toHaveLength(1);
      expect((await deactivateCat(cat.id)).status).toBe(200);
    });
    it('refuses with 409 CATEGORY_IN_USE when an item references it', async () => {
      const cat = (await createCat({ name: n('Del item') })).json.data;
      await db.orm.public.Item.create({ name: n('Del item product'), itemType: 'product', categoryId: cat.id });
      const res = await deleteCat(cat.id);
      expect([res.status, res.json.error.code]).toEqual([409, 'CATEGORY_IN_USE']);
    });
    it('needs the matching category permission, and 404/422 for unknown/malformed ids', async () => {
      const cat = (await createCat({ name: n('Del perm') })).json.data;
      expect((await deleteCat(cat.id, staff)).status).toBe(403);
      expect((await call(catDelete as THandler, 'DELETE', { params: { categoryId: cat.id } })).status).toBe(401);
      expect((await deleteCat(randomUUID())).status).toBe(404);
      expect((await deleteCat('nope')).status).toBe(422);
      expect((await getCat(cat.id)).status).toBe(200);
    });
  });

  describe('SUB-05 delete subcategory', () => {
    it('deletes an unused subcategory and leaves the category and siblings', async () => {
      const cat = (await createCat({ name: n('Del sub parent'), subcategories: [n('Gone'), n('Stays')] })).json.data;
      const gone = cat.subcategories.find((x: { name: string }) => x.name === n('Gone'));
      const detail = (await getCat(cat.id)).json.data;
      expect(detail.subcategories.every((x: { removable: boolean }) => x.removable)).toBe(true);
      const res = await deleteSub(gone.id);
      expect(res.status).toBe(200);
      expect(res.json.data).toEqual({ id: gone.id, categoryId: cat.id, name: n('Gone') });
      expect((await getCat(cat.id)).json.data.subcategories.map((x: { name: string }) => x.name)).toEqual([n('Stays')]);
      const audit = await db.orm.public.AuditLog.where({ entityId: gone.id, action: 'subcategory.deleted' }).first();
      expect(audit?.entityType).toBe('subcategory');
      expect((await deleteSub(gone.id)).status).toBe(404);
    });
    it('refuses with 409 SUBCATEGORY_IN_USE when referenced; the detail flags it and deactivate works', async () => {
      const cat = (await createCat({ name: n('Used sub parent'), subcategories: [n('Used sub'), n('Free sub')] })).json.data;
      const used = cat.subcategories.find((x: { name: string }) => x.name === n('Used sub'));
      await db.orm.public.Transaction.create({
        referenceNo: `T-${randomUUID().slice(0, 12)}`, type: 'income', occurredAt: new Date(),
        categoryId: cat.id, subcategoryId: used.id, unitPrice: '5.00', subtotal: '5.00', total: '5.00',
        paymentMethodId, recordedById: adminId,
      } as never);
      await db.orm.public.Item.create({
        name: n('Sub item'), itemType: 'product', categoryId: cat.id, subcategoryId: used.id,
      });
      const flags = (await getCat(cat.id)).json.data.subcategories;
      expect(flags.find((x: { id: string }) => x.id === used.id))
        .toMatchObject({ removable: false, transactionCount: 1, itemCount: 1 });
      expect(flags.find((x: { name: string }) => x.name === n('Free sub')))
        .toMatchObject({ removable: true, transactionCount: 0, itemCount: 0 });
      const res = await deleteSub(used.id);
      expect([res.status, res.json.error.code]).toEqual([409, 'SUBCATEGORY_IN_USE']);
      expect((await deactivateSub(used.id)).json.data.status).toBe('inactive');
    });
    it('also blocks deleting the parent while only one of its subcategories is referenced', async () => {
      const cat = (await createCat({ name: n('Parent blocked'), subcategories: [n('Ref sub')] })).json.data;
      await db.orm.public.Item.create({
        name: n('Ref item'), itemType: 'product', categoryId: cat.id, subcategoryId: cat.subcategories[0].id,
      });
      expect((await deleteCat(cat.id)).json.error.code).toBe('CATEGORY_IN_USE');
    });
    it('needs the matching category permission, and 404/422 for unknown/malformed ids', async () => {
      const cat = (await createCat({ name: n('Sub perm'), subcategories: [n('Sub perm child')] })).json.data;
      const id = cat.subcategories[0].id;
      expect((await deleteSub(id, staff)).status).toBe(403);
      expect((await deleteSub(randomUUID())).status).toBe(404);
      expect((await deleteSub('nope')).status).toBe(422);
      expect((await getCat(cat.id)).json.data.subcategories).toHaveLength(1);
    });
  });

  describe('LKP-01 lookups cache', () => {
    it('serves the active tree, ETag/304, and invalidates on every mutation', async () => {
      const first = await lookups();
      expect(first.status).toBe(200);
      const version = first.json.data.version;
      expect(first.headers.get('etag')).toBe(`"${version}"`);
      expect(first.headers.get('x-lookups-version')).toBe(version);
      expect((await lookups(admin, { 'if-none-match': `"${version}"` })).status).toBe(304);

      const cat = (await createCat({ name: n('Cache cat') })).json.data;
      const afterCreate = await lookups();
      expect(lookupIds(afterCreate)).toContain(cat.id);
      expect(afterCreate.json.data.version).not.toBe(version);

      await patchCat(cat.id, { name: n('Cache cat renamed') });
      const renamed = (await lookups()).json.data.categories.find((c: { id: string }) => c.id === cat.id);
      expect(renamed.name).toBe(n('Cache cat renamed'));

      await deactivateCat(cat.id);
      expect(lookupIds(await lookups())).not.toContain(cat.id);
      expect((await lookups(admin, { 'if-none-match': `"${afterCreate.json.data.version}"` })).status).toBe(200);
    });
    it('sorts by sortOrder and exposes no status or inactive records', async () => {
      const tree = (await lookups()).json.data.categories;
      const orders = tree.map((c: { sortOrder: number }) => c.sortOrder);
      expect(orders).toEqual([...orders].sort((a: number, b: number) => a - b));
      expect(tree.every((c: object) => !('status' in c))).toBe(true);
      expect((await call(lookupsGet as THandler, 'GET', { token: admin, query: '?include=payments' })).status).toBe(400);
    });
  });

  describe('database integrity', () => {
    it('keeps the case-insensitive unique indexes and RESTRICT foreign keys', async () => {
      const cat = (await createCat({ name: n('Integrity') })).json.data;
      const sub = (await createSub(cat.id, { name: n('Integrity sub') })).json.data;
      await expect(db.orm.public.Category.create({ name: n('INTEGRITY') })).rejects.toThrow();
      await expect(db.orm.public.Category.where({ id: cat.id }).delete()).rejects.toThrow();
      await expect(db.orm.public.Subcategory.where({ id: sub.id }).update({ name: 'x'.repeat(61) })).rejects.toThrow();
    });
  });
});
