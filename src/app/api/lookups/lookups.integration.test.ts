import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { invalidateCategoryLookups } from '@/lib/categories/lookup-cache';
import { db } from '@/prisma/db';

import { GET } from './route';

import type { TTestJson } from '@/lib/common/test-json';

// Integration: real database + real JWT sessions. Requires a MIGRATED and SEEDED *test*
// database (npm run seed). Refuses to run against a database whose URL lacks "test".
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('lookups', databaseUrl, describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
  readonly headers: Headers;
  readonly text: string;
}

async function lookups(
  token?: string,
  options: { headers?: Record<string, string>; query?: string } = {},
): Promise<IResult> {
  const headers: Record<string, string> = { ...options.headers };
  if (token) headers['authorization'] = `Bearer ${token}`;
  const req = new NextRequest(`http://localhost/api/lookups${options.query ?? ''}`, { headers });
  const res = await GET(req);
  const text = await res.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, headers: res.headers, text };
}

SUITE('Lookups API (LKP-01)', () => {
  const tag = randomUUID().slice(0, 6);
  let admin = '';
  let staff = '';
  let ceo = '';
  let staffUserId = '';

  async function makeUser(roleName: string, name = `${roleName} ${tag}`): Promise<[string, string]> {
    const orm = db.orm.public;
    const role = await orm.Role.where({ name: roleName }).first();
    if (!role) throw new Error(`role ${roleName} missing; run npm run seed`);
    const user = await orm.User.create({
      name,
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

  beforeAll(async () => {
    [admin] = await makeUser('Admin');
    [staff, staffUserId] = await makeUser('Staff', `Lookup Staff ${tag}`);
    [ceo] = await makeUser('CEO');
  });

  describe('authentication', () => {
    it('rejects missing and invalid tokens with the standard envelope', async () => {
      const missing = await lookups();
      expect(missing.status).toBe(401);
      expect(missing.json.success).toBe(false);
      expect(missing.json.meta.requestId).toBeTruthy();
      expect((await lookups('not-a-jwt')).status).toBe(401);
    });
    it('serves Admin, Staff and CEO', async () => {
      for (const token of [admin, staff, ceo]) {
        const res = await lookups(token);
        expect(res.status).toBe(200);
        expect(res.json.success).toBe(true);
      }
    });
    it('rejects query parameters', async () => {
      expect((await lookups(admin, { query: '?include=payments' })).status).toBe(400);
    });
  });

  describe('contents', () => {
    it('returns the closed enums and analytics options', async () => {
      const { data } = (await lookups(staff)).json;
      expect(data.transactionTypes).toEqual(['income', 'expense', 'refund']);
      expect(data.transactionStatuses).toContain('partially_refunded');
      expect(data.itemTypes).toEqual(['product', 'service']);
      expect(data.compareOptions).toEqual(['previous_period', 'previous_year', 'none']);
      expect(data.granularities).toEqual(['day', 'week', 'month', 'year']);
      expect(data.datePresets).toContain('last_30_days');
    });
    // Test rows sort first (negative sortOrder): other suites leave 100+ methods in the shared
    // test database, and the endpoint caps the list.
    it('lists only active payment methods, in sort order', async () => {
      const active = await db.orm.public.PaymentMethod.create({ name: `Active PM ${tag}`, code: `active_${tag}`, sortOrder: -9001 });
      const inactive = await db.orm.public.PaymentMethod.create({
        name: `Inactive PM ${tag}`, code: `inactive_${tag}`, sortOrder: -9000, status: 'inactive',
      });
      const { paymentMethods } = (await lookups(staff)).json.data;
      const ids = paymentMethods.map((m: { id: string }) => m.id);
      expect(ids).toContain(active.id);
      expect(ids).not.toContain(inactive.id);
      const orders = paymentMethods.map((m: { sortOrder: number }) => m.sortOrder);
      expect(orders).toEqual([...orders].sort((a: number, b: number) => a - b));
    });
    it('lists only active categories and subcategories, nested under their parent', async () => {
      const orm = db.orm.public;
      const cat = await orm.Category.create({ name: `Lk cat ${tag}`, kind: 'income', sortOrder: -9001 });
      const off = await orm.Category.create({ name: `Lk off ${tag}`, kind: 'income', sortOrder: -9000, status: 'inactive' });
      const sub = await orm.Subcategory.create({ categoryId: cat.id, name: `Lk sub ${tag}`, sortOrder: 1 });
      const offSub = await orm.Subcategory.create({ categoryId: cat.id, name: `Lk offsub ${tag}`, sortOrder: 2, status: 'inactive' });
      invalidateCategoryLookups();
      const { income } = (await lookups(staff)).json.data.categories;
      const node = income.find((c: { id: string }) => c.id === cat.id);
      expect(node.subcategories.map((s: { id: string }) => s.id)).toEqual([sub.id]);
      expect(income.map((c: { id: string }) => c.id)).not.toContain(off.id);
      expect(JSON.stringify(income)).not.toContain(offSub.id);
      expect('status' in node).toBe(false);
    });
  });

  describe('permission filtering', () => {
    it('gives staff options only to callers with user:manage', async () => {
      const adminData = (await lookups(admin)).json.data;
      const staffData = (await lookups(staff)).json.data;
      expect('staff' in staffData).toBe(false);
      expect(adminData.staff.map((s: { id: string }) => s.id)).toContain(staffUserId);
    });
    it('exposes only id and name, and only active users', async () => {
      const off = await db.orm.public.User.create({
        name: `Lk inactive ${tag}`,
        email: `inactive-${tag}@example.test`,
        passwordHash: await hashPassword('Passw0rd!x'),
        roleId: (await db.orm.public.Role.where({ name: 'Staff' }).first())!.id,
        status: 'inactive',
      });
      const res = await lookups(admin);
      for (const option of res.json.data.staff) {
        expect(Object.keys(option).sort()).toEqual(['id', 'name']);
      }
      expect(res.json.data.staff.map((s: { id: string }) => s.id)).not.toContain(off.id);
      expect(res.text).not.toMatch(/passwordHash|password_hash|example\.test/);
    });
  });

  describe('ETag caching', () => {
    it('returns 200 with a private ETag, then 304 without a body on a match', async () => {
      const first = await lookups(admin);
      const etag = first.headers.get('etag');
      expect(etag).toBe(`"${first.json.data.version}"`);
      expect(first.headers.get('cache-control')).toBe('private, no-cache');
      const second = await lookups(admin, { headers: { 'if-none-match': etag! } });
      expect(second.status).toBe(304);
      expect(second.text).toBe('');
      expect(second.headers.get('etag')).toBe(etag);
      expect((await lookups(admin, { headers: { 'if-none-match': `W/${etag}` } })).status).toBe(304);
      expect((await lookups(admin, { headers: { 'if-none-match': '"stale", *' } })).status).toBe(304);
      expect((await lookups(admin, { headers: { 'if-none-match': '"stale"' } })).status).toBe(200);
    });
    it('does not let one audience revalidate against another audience\'s ETag', async () => {
      const adminEtag = (await lookups(admin)).headers.get('etag');
      const staffEtag = (await lookups(staff)).headers.get('etag');
      expect(adminEtag).not.toBe(staffEtag);
      expect((await lookups(staff, { headers: { 'if-none-match': adminEtag! } })).status).toBe(200);
    });
    it('issues a new ETag when payment methods or staff change', async () => {
      const before = (await lookups(admin)).headers.get('etag')!;
      const method = await db.orm.public.PaymentMethod.create({ name: `ETag PM ${tag}`, code: `etag_${tag}`, sortOrder: -9002 });
      const afterAdd = await lookups(admin, { headers: { 'if-none-match': before } });
      expect(afterAdd.status).toBe(200);
      const etagAdd = afterAdd.headers.get('etag')!;
      expect(etagAdd).not.toBe(before);
      await db.orm.public.PaymentMethod.where({ id: method.id }).update({ status: 'inactive' });
      expect((await lookups(admin, { headers: { 'if-none-match': etagAdd } })).status).toBe(200);
      await makeUser('Staff', `ETag Staff ${tag}`);
      expect((await lookups(admin, { headers: { 'if-none-match': before } })).status).toBe(200);
    });
  });
});
