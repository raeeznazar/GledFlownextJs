import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { DELETE as deleteHandler } from './[userId]/route';

// Integration: needs a migrated and seeded *test* database (see customers.integration.test.ts).
const SUITE = selectIntegrationSuite('users-delete', process.env['DATABASE_URL'] ?? '', describe);

SUITE('USR-08 delete user (admin only)', () => {
  const tag = randomUUID().slice(0, 8);
  let admin = '';
  let adminId = '';
  let staff = '';
  let categoryId = '';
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

  const remove = async (id: string, token = admin): Promise<{ status: number; json: any }> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const req = new NextRequest(`http://localhost/api/users/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await deleteHandler(req, { params: Promise.resolve({ userId: id }) });
    return { status: res.status, json: await res.json() };
  };

  beforeAll(async () => {
    [admin, adminId] = await makeUser('Admin');
    [staff] = await makeUser('Staff');
    categoryId = (await db.orm.public.Category.create({ name: `Cat ${tag}` })).id;
    paymentMethodId = (await db.orm.public.PaymentMethod.create({
      name: `PM ${tag}`, code: `pm_${tag.replace(/[^a-z0-9]/gi, '').toLowerCase()}`,
    })).id;
  });

  it('is refused for a non-admin', async () => {
    const [, victim] = await makeUser('Staff');
    expect((await remove(victim, staff)).status).toBe(403);
    expect(await db.orm.public.User.where({ id: victim }).first()).not.toBeNull();
  });

  it('refuses deleting yourself', async () => {
    const res = await remove(adminId);
    expect(res.status).toBe(409);
    expect(res.json.code).toBe('USER_CANNOT_DELETE_SELF');
  });

  it('deletes an unused user and audits it', async () => {
    const [, id] = await makeUser('Staff');
    expect((await remove(id)).status).toBe(200);
    expect(await db.orm.public.User.where({ id }).first()).toBeNull();
    const logs = await db.orm.public.AuditLog.where({ entityId: id, action: 'user.deleted' }).all();
    expect(logs).toHaveLength(1);
    expect((await remove(id)).status).toBe(404);
  });

  it('refuses a user with recorded transactions', async () => {
    const [, id] = await makeUser('Staff');
    await db.orm.public.Transaction.create({
      referenceNo: `T-${randomUUID().slice(0, 12)}`,
      type: 'income', status: 'completed', occurredAt: new Date(), categoryId,
      unitPrice: '10.00', subtotal: '10.00', total: '10.00', refundedAmount: '0.00',
      paymentMethodId, recordedById: id,
    } as never);
    const res = await remove(id);
    expect(res.status).toBe(409);
    expect(res.json.code).toBe('USER_IN_USE');
    expect(await db.orm.public.User.where({ id }).first()).not.toBeNull();
  });
});
