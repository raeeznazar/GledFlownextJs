import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { GET } from './route';

import type { TTestJson } from '@/lib/common/test-json';

// Integration: real database + real JWT sessions. Requires a MIGRATED and SEEDED *test*
// database (npm run seed) that also has the SRC-01 indexes. Refuses to run against a database
// whose URL lacks "test".
const databaseUrl = process.env['DATABASE_URL'] ?? '';
const SUITE = selectIntegrationSuite('search', databaseUrl, describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
  readonly text: string;
}

async function search(token: string | undefined, query: string): Promise<IResult> {
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  const res = await GET(new NextRequest(`http://localhost/api/search${query}`, { headers }));
  const text = await res.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
}

SUITE('Global search API (SRC-01)', () => {
  const tag = randomUUID().slice(0, 6);
  const needle = `zq${tag}`; // unlikely to appear in seeded data
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let paymentMethodId = '';
  let ownTxnId = '';
  let otherTxnId = '';
  let amountTxnId = '';
  let expenseTxnId = '';

  async function roleWith(label: string, keys: string[]): Promise<string> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Srch ${label} ${tag}`, description: 'test', experience: 'operations' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    return role.id;
  }

  async function makeUser(label: string, keys: string[], over: Record<string, unknown> = {}): Promise<void> {
    const orm = db.orm.public;
    const user = await orm.User.create({
      name: `${label} ${needle}`,
      email: `srch-${label}-${randomUUID().slice(0, 6)}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'),
      roleId: await roleWith(label, keys),
      ...over,
    } as never);
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const { token } = await signAccessToken({ userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion });
    tokens[label] = token;
    ids[label] = user.id;
  }

  const txn = (referenceNo: string, total: string, recordedById: string, over: Record<string, unknown> = {}) =>
    db.orm.public.Transaction.create({
      referenceNo, type: 'income', status: 'completed', occurredAt: new Date(), quantity: '1',
      unitPrice: total, subtotal: total, total, discountAmount: '0.00',
      paymentMethodId, recordedById, ...over,
    } as never);

  const ALL = ['transaction:view_all', 'customer:view', 'item:view', 'user:manage'];

  beforeAll(async () => {
    const orm = db.orm.public;
    paymentMethodId = (await orm.PaymentMethod.where({ status: 'active' }).first())!.id;
    await makeUser('everything', ALL, { username: `every${tag}`, phone: `+9199${tag.replace(/\D/g, '0')}00000`.slice(0, 13) });
    await makeUser('ownOnly', ['transaction:view_own']);
    await makeUser('customersOnly', ['customer:view']);
    await makeUser('itemsOnly', ['item:view']);
    await makeUser('usersOnly', ['user:manage']);
    await makeUser('expenseOnly', ['expense:view_all']);
    await makeUser('nothing', []);
    await makeUser('inactive', [], { status: 'inactive' });

    const category = (await orm.Category.where({ status: 'active' }).first())!;
    await orm.Customer.create({ name: `Anu ${needle}`, phone: `+9198${tag.replace(/\D/g, '1')}111111`.slice(0, 13), email: `cust-${tag}@example.test`, notes: 'PRIVATE-NOTE' } as never);
    await orm.Customer.create({ name: `Anu inactive ${needle}`, status: 'inactive' } as never);
    await orm.Item.create({ name: `Printing ${needle}`, itemType: 'service', categoryId: category.id, defaultPrice: '120.00', standardCost: '40.00' } as never);
    await orm.Item.create({ name: `Printing off ${needle}`, itemType: 'product', categoryId: category.id, status: 'inactive' } as never);
    ownTxnId = (await txn(`SRC-${needle}-OWN`, '777.31', ids['ownOnly']!, { remarks: 'PRIVATE-REMARK' })).id;
    otherTxnId = (await txn(`SRC-${needle}-OTHER`, '888.31', ids['everything']!)).id;
    amountTxnId = ownTxnId;
    expenseTxnId = (await txn(`SRC-${needle}-EXP`, '55.31', ids['everything']!, { type: 'expense' })).id;
  });

  describe('validation and authentication', () => {
    it('requires a valid access token', async () => {
      const res = await search(undefined, `?q=${needle}`);
      expect(res.status).toBe(401);
      expect(res.json.success).toBe(false);
      expect((await search('not-a-jwt', `?q=${needle}`)).status).toBe(401);
    });
    it.each([['q=a'], ['q='], ['q=%20%20'], [''], [`q=${'a'.repeat(101)}`]])(
      'rejects a bad q (%s)', async query => {
        const res = await search(tokens['everything'], query ? `?${query}` : '');
        expect(res.status).toBe(400);
        expect(res.json.error.details.length).toBeGreaterThan(0);
      },
    );
    it.each([['limit=0'], ['limit=21'], ['limit=x'], ['limit=-3']])('rejects %s', async limit => {
      expect((await search(tokens['everything'], `?q=${needle}&${limit}`)).status).toBe(400);
    });
    it('accepts two characters', async () => {
      expect((await search(tokens['everything'], '?q=an')).status).toBe(200);
    });
  });

  describe('permission-to-group mapping', () => {
    const groups = async (label: string): Promise<string[]> =>
      Object.keys((await search(tokens[label], `?q=${needle}`)).json.data).sort();

    it('returns every group to a caller with every permission', async () => {
      expect(await groups('everything')).toEqual(['customers', 'items', 'transactions', 'users']);
    });
    it('omits unpermitted groups instead of failing the search', async () => {
      expect(await groups('ownOnly')).toEqual(['transactions']);
      expect(await groups('customersOnly')).toEqual(['customers']);
      expect(await groups('itemsOnly')).toEqual(['items']);
      expect(await groups('usersOnly')).toEqual(['users']);
      expect(await groups('nothing')).toEqual([]);
      expect((await search(tokens['nothing'], `?q=${needle}`)).status).toBe(200);
    });
    it('returns a permitted group as an empty array when nothing matches', async () => {
      const res = await search(tokens['everything'], `?q=nomatch${randomUUID().slice(0, 8)}`);
      expect(res.json.data).toEqual({ transactions: [], customers: [], items: [], users: [] });
    });
  });

  describe('transactions', () => {
    it('finds by reference number and by exact amount', async () => {
      const byRef = (await search(tokens['everything'], `?q=${needle}-OWN`)).json.data.transactions;
      expect(byRef.map((t: { id: string }) => t.id)).toEqual([ownTxnId]);
      expect(byRef[0]).toMatchObject({ referenceNo: `SRC-${needle}-OWN`, total: '777.31', type: 'income' });
      const byAmount = (await search(tokens['everything'], '?q=777.31')).json.data.transactions;
      expect(byAmount.map((t: { id: string }) => t.id)).toContain(amountTxnId);
    });
    it('finds by exact transaction id', async () => {
      const byId = (await search(tokens['everything'], `?q=${otherTxnId}`)).json.data.transactions;
      expect(byId.map((t: { id: string }) => t.id)).toEqual([otherTxnId]);
    });
    it('shows view_all everything but view_own only the caller\'s own recordings', async () => {
      const all = (await search(tokens['everything'], `?q=SRC-${needle}`)).json.data.transactions;
      expect(all.map((t: { id: string }) => t.id).sort()).toEqual([ownTxnId, otherTxnId].sort());
      const own = (await search(tokens['ownOnly'], `?q=SRC-${needle}`)).json.data.transactions;
      expect(own.map((t: { id: string }) => t.id)).toEqual([ownTxnId]);
      expect((await search(tokens['ownOnly'], `?q=${otherTxnId}`)).json.data.transactions).toEqual([]);
    });
    it('scopes expenses by expense:* and incomes by transaction:*, never mixing them', async () => {
      const q = `?q=SRC-${needle}`;
      const idsOf = async (label: string): Promise<string[]> =>
        (await search(tokens[label], q)).json.data.transactions.map((t: { id: string }) => t.id);
      expect(await idsOf('expenseOnly')).toEqual([expenseTxnId]);
      expect(await idsOf('ownOnly')).toEqual([ownTxnId]);
      expect((await idsOf('everything')).sort()).toEqual([ownTxnId, otherTxnId].sort());
    });
    it('exposes only the summary fields', async () => {
      const res = await search(tokens['everything'], `?q=${needle}-OWN`);
      expect(Object.keys(res.json.data.transactions[0]).sort()).toEqual(['id', 'occurredAt', 'referenceNo', 'total', 'type']);
      expect(res.text).not.toContain('PRIVATE-REMARK');
    });
  });

  describe('customers', () => {
    it('finds by name, phone and email, active only, without private fields', async () => {
      const byName = await search(tokens['customersOnly'], `?q=Anu%20${needle}`);
      const names = byName.json.data.customers.map((c: { name: string }) => c.name);
      expect(names).toEqual([`Anu ${needle}`]);
      expect(Object.keys(byName.json.data.customers[0]).sort()).toEqual(['id', 'name', 'phone']);
      expect(byName.text).not.toContain('PRIVATE-NOTE');
      const phone = byName.json.data.customers[0].phone as string;
      const byPhone = await search(tokens['customersOnly'], `?q=${encodeURIComponent(phone.slice(-7))}`);
      expect(byPhone.json.data.customers.map((c: { name: string }) => c.name)).toContain(`Anu ${needle}`);
      const byEmail = await search(tokens['customersOnly'], `?q=cust-${tag}`);
      expect(byEmail.json.data.customers).toHaveLength(1);
    });
  });

  describe('items', () => {
    it('finds active items by name with only the safe fields', async () => {
      const res = await search(tokens['itemsOnly'], `?q=Printing%20${needle}`);
      expect(res.json.data.items).toHaveLength(1);
      expect(res.json.data.items[0]).toMatchObject({ name: `Printing ${needle}`, type: 'service', defaultPrice: '120.00' });
      expect(Object.keys(res.json.data.items[0]).sort()).toEqual(['defaultPrice', 'id', 'name', 'type']);
      expect(res.text).not.toContain('40.00');
    });
  });

  describe('users', () => {
    it('finds by name and username, never exposing secrets', async () => {
      const byName = await search(tokens['usersOnly'], `?q=everything%20${needle}`);
      const hit = byName.json.data.users.find((u: { id: string }) => u.id === ids['everything']);
      expect(hit).toBeTruthy();
      expect(Object.keys(hit).sort()).toEqual(['email', 'id', 'name', 'phone', 'role', 'status', 'username']);
      expect(Object.keys(hit.role).sort()).toEqual(['id', 'name']);
      expect(byName.text).not.toMatch(/password|token|hash/i);
      const byUsername = await search(tokens['usersOnly'], `?q=every${tag}`);
      expect(byUsername.json.data.users.map((u: { id: string }) => u.id)).toContain(ids['everything']);
    });
  });

  describe('limits', () => {
    it('applies the limit to each group independently, defaulting to 5', async () => {
      const orm = db.orm.public;
      const category = (await orm.Category.where({ status: 'active' }).first())!;
      const marker = `lim${tag}`;
      for (let i = 0; i < 7; i += 1) {
        await orm.Item.create({ name: `${marker} item ${i}`, itemType: 'product', categoryId: category.id } as never);
        await orm.Customer.create({ name: `${marker} cust ${i}` } as never);
      }
      const dflt = (await search(tokens['everything'], `?q=${marker}`)).json.data;
      expect(dflt.items).toHaveLength(5);
      expect(dflt.customers).toHaveLength(5);
      const two = (await search(tokens['everything'], `?q=${marker}&limit=2`)).json.data;
      expect([two.items.length, two.customers.length]).toEqual([2, 2]);
      const max = (await search(tokens['everything'], `?q=${marker}&limit=20`)).json.data;
      expect([max.items.length, max.customers.length]).toEqual([7, 7]);
    });
  });

  describe('wildcard safety', () => {
    it('treats % and _ in q literally', async () => {
      const res = await search(tokens['everything'], '?q=%25%25');
      expect(res.status).toBe(200);
      expect(res.json.data.customers).toEqual([]);
      expect((await search(tokens['everything'], "?q=x'%3B%20DROP%20TABLE%20users%3B--")).status).toBe(200);
    });
  });
});
