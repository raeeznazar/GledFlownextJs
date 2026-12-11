import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { GET } from './route';

import type { TTestJson } from '@/lib/common/test-json';

// Integration: real DB + real JWT sessions. Refuses to run unless the DB URL contains "_test".
const SUITE = selectIntegrationSuite('audit-logs', process.env['DATABASE_URL'] ?? '', describe);


async function get(query: string, token?: string): Promise<{ status: number; json: TTestJson }> {
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  const res = await GET(new NextRequest(`http://localhost/api/audit-logs${query}`, { headers }));
  return { status: res.status, json: await res.json() };
}

SUITE('Audit logs (AUD-01)', () => {
  const tag = randomUUID().slice(0, 6);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const txnId = randomUUID();
  const created: string[] = [];

  async function makeUser(label: string, keys: string[]): Promise<void> {
    const orm = db.orm.public;
    const role = await orm.Role.create({ name: `Aud ${label} ${tag}`, description: 'test', experience: 'operations' } as never);
    for (const key of keys) {
      const permission = await orm.Permission.where({ key }).first();
      if (!permission) throw new Error(`permission ${key} missing; run npm run seed`);
      await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`, email: `aud-${label}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'), roleId: role.id,
    });
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3600_000),
    });
    tokens[label] = (await signAccessToken({ userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion })).token;
    ids[label] = user.id;
  }

  async function log(over: Record<string, unknown>): Promise<void> {
    const row = await db.orm.public.AuditLog.create({
      userId: ids['viewer'], action: 'transaction.updated', entityType: 'transaction', entityId: txnId, ...over,
    } as never);
    created.push(row.id);
  }

  beforeAll(async () => {
    await makeUser('viewer', ['audit:view']);
    await makeUser('nobody', ['dashboard:view']);
    // 2017 keeps these rows away from every other suite. One transaction's edit history + noise.
    await log({ entityLabel: `TXN-${tag}`, changes: { total: { old: '1500.00', new: '1800.00' } }, reason: 'typo', createdAt: new Date('2017-03-01T10:00:00Z') });
    await log({ entityLabel: `TXN-${tag}`, changes: { total: { old: '1800.00', new: '1750.00' } }, createdAt: new Date('2017-03-02T10:00:00Z') });
    await log({ action: 'transaction.cancelled', createdAt: new Date('2017-03-03T10:00:00Z') });
    await log({ action: 'item.deactivated', entityType: 'item', entityId: randomUUID(), createdAt: new Date('2017-03-04T10:00:00Z') });
    await log({ action: 'auth.login', entityType: null, entityId: null, metadata: { refreshToken: 'SECRET-VALUE', note: 'ok' }, createdAt: new Date('2017-03-05T10:00:00Z') });
  });

  afterAll(async () => {
    for (const id of created) await db.orm.public.AuditLog.where({ id }).deleteAll();
  });

  it('401 without or with a bad token; 403 without audit:view', async () => {
    expect((await get('')).status).toBe(401);
    expect((await get('', 'bad')).status).toBe(401);
    const denied = await get('', tokens['nobody']);
    expect([denied.status, denied.json.error.code]).toEqual([403, 'PERMISSION_DENIED']);
  });

  it('lists with the default envelope, newest first', async () => {
    const { status, json } = await get('', tokens['viewer']);
    expect(status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.meta).toMatchObject({ page: 1, limit: 20, sortOrder: 'desc', requestId: expect.any(String) });
    const times = json.data.map((r: TTestJson) => r.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('paginates in the database with accurate totals', async () => {
    const range = `startDate=2017-03-01&endDate=2017-03-31&actorId=${ids['viewer']}`;
    const p1 = await get(`?${range}&limit=2&page=1`, tokens['viewer']);
    const p2 = await get(`?${range}&limit=2&page=2`, tokens['viewer']);
    expect(p1.json.meta).toMatchObject({ total: 5, totalPages: 3, hasNextPage: true });
    expect(p1.json.data).toHaveLength(2);
    expect(p2.json.data).toHaveLength(2);
    expect(p1.json.data[0].id).not.toBe(p2.json.data[0].id);
    expect((await get(`?${range}&limit=2&page=9`, tokens['viewer'])).json.data).toEqual([]);
  });

  it('filters by entityType, entityId, actorId, action and date range, combined with AND', async () => {
    const q = (s: string) => get(`?${s}`, tokens['viewer']).then(r => r.json.data as TTestJson[]);
    expect(await q(`entityType=transaction&entityId=${txnId}`)).toHaveLength(3);
    expect(await q(`action=update&entityId=${txnId}`)).toHaveLength(2);
    expect((await q(`action=cancel&entityId=${txnId}`)).map(r => r.event)).toEqual(['transaction.cancelled']);
    expect(await q(`entityType=item&actorId=${ids['viewer']}&startDate=2017-03-01&endDate=2017-03-31`)).toHaveLength(1);
    expect(await q(`entityType=transaction&actorId=${ids['viewer']}&action=update&startDate=2017-03-02&endDate=2017-03-02`)).toHaveLength(1);
    expect((await q(`entityType=auth&actorId=${ids['viewer']}&action=login&startDate=2017-03-01&endDate=2017-03-31`))[0]?.event).toBe('auth.login');
    expect(await q(`entityId=${randomUUID()}`)).toEqual([]);
  });

  it('sorts ascending and descending', async () => {
    const asc = (await get(`?entityId=${txnId}&sortOrder=asc`, tokens['viewer'])).json.data;
    const desc = (await get(`?entityId=${txnId}&sortOrder=desc`, tokens['viewer'])).json.data;
    expect(asc.map((r: TTestJson) => r.id)).toEqual(desc.map((r: TTestJson) => r.id).reverse());
    expect(asc[0].createdAt < asc[2].createdAt).toBe(true);
  });

  it('returns transaction edit history with old/new values and the actor', async () => {
    const { json } = await get(`?entityType=transaction&entityId=${txnId}&action=update&sortOrder=asc`, tokens['viewer']);
    expect(json.data[0]).toMatchObject({
      action: 'update', actor: { id: ids['viewer'] }, entityLabel: `TXN-${tag}`, reason: 'typo',
      oldValue: { total: '1500.00' }, newValue: { total: '1800.00' },
    });
    expect(json.data[1]).toMatchObject({ oldValue: { total: '1800.00' }, newValue: { total: '1750.00' } });
  });

  it('never returns secrets', async () => {
    const res = await get(`?action=login&actorId=${ids['viewer']}&startDate=2017-03-01&endDate=2017-03-31`, tokens['viewer']);
    expect(JSON.stringify(res.json)).not.toContain('SECRET-VALUE');
    expect(res.json.data[0].metadata).toEqual({ refreshToken: '[REDACTED]', note: 'ok' });
  });

  it.each([
    ['entityType=session'], ['action=transaction.updated'], ['startDate=2026-13-01'],
    ['startDate=2026-02-01&endDate=2026-01-01'], ['actorId=nope'], ['limit=0'],
  ])('422 for invalid query %s', async query => {
    const res = await get(`?${query}`, tokens['viewer']);
    expect([res.status, res.json.error.code]).toEqual([422, 'VALIDATION_FAILED']);
  });
});
