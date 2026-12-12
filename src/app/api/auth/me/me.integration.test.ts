import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { PATCH } from './route';

// Integration: needs a migrated and seeded *test* database (see customers.integration.test.ts).
const SUITE = selectIntegrationSuite('auth-me', process.env['DATABASE_URL'] ?? '', describe);

const PASSWORD = 'Passw0rd!x';

SUITE('PATCH /api/auth/me (own email and phone)', () => {
  const tag = randomUUID().slice(0, 8);
  let token = '';
  let otherEmail = '';

  async function makeUser(withUsername: boolean): Promise<{ token: string; email: string }> {
    const orm = db.orm.public;
    const role = await orm.Role.where({ name: 'Staff' }).first();
    if (!role) throw new Error('role Staff missing; run npm run seed');
    const email = `me-${randomUUID().slice(0, 6)}-${tag}@example.test`;
    const user = await orm.User.create({
      name: `Me ${tag}`, email, username: withUsername ? `me${randomUUID().slice(0, 8)}` : null,
      passwordHash: await hashPassword(PASSWORD), roleId: role.id,
    });
    const session = await orm.Session.create({
      userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const signed = await signAccessToken({
      userId: user.id, sessionId: session.id, permissionsVersion: user.permissionsVersion,
    });
    return { token: signed.token, email };
  }

  const patch = async (body: unknown, as = token): Promise<{ status: number; json: any }> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const res = await PATCH(new NextRequest('http://localhost/api/auth/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${as}` },
      body: JSON.stringify(body),
    }));
    return { status: res.status, json: await res.json() };
  };

  beforeAll(async () => {
    ({ token } = await makeUser(true));
    ({ email: otherEmail } = await makeUser(true));
  });

  it('changes email (lower-cased) and normalises phone', async () => {
    const res = await patch({
      email: `New-${tag}@Example.test`, phone: '9847012345', currentPassword: PASSWORD,
    });
    expect(res.status).toBe(200);
    expect(res.json.data.email).toBe(`new-${tag}@example.test`);
    expect(res.json.data.phone).toBe('+919847012345');
  });

  it('rejects an email another user has, and an invalid phone', async () => {
    const taken = await patch({ email: otherEmail, currentPassword: PASSWORD });
    expect(taken.status).toBe(409);
    expect(taken.json.code).toBe('USER_EMAIL_TAKEN');
    expect((await patch({ phone: 'not a phone' })).status).toBe(422);
  });

  it('requires an email or a username to remain', async () => {
    const noUsername = await makeUser(false);
    const res = await patch({ email: null, currentPassword: PASSWORD }, noUsername.token);
    expect(res.status).toBe(422);
    expect((await patch({ email: null, currentPassword: PASSWORD })).status).toBe(200);
  });
  it('requires the current password to change the login email', async () => {
    const user = await makeUser(true);
    const missing = await patch({ email: `m-${tag}@example.test` }, user.token);
    expect(missing.status).toBe(422);
    expect(missing.json.errors.currentPassword).toEqual(['REQUIRED']);

    const wrong = await patch({ email: `m-${tag}@example.test`, currentPassword: 'nope' }, user.token);
    expect(wrong.status).toBe(422);
    expect(wrong.json.errors.currentPassword).toEqual(['INCORRECT']);

    const ok = await patch({ email: `m-${tag}@example.test`, currentPassword: PASSWORD }, user.token);
    expect(ok.status).toBe(200);
  });

  it('does not require the password for phone-only changes', async () => {
    const user = await makeUser(true);
    expect((await patch({ phone: '9847012346' }, user.token)).status).toBe(200);
  });

  it('records a login-identifier change in the audit log', async () => {
    const user = await makeUser(true);
    await patch({ email: `a-${tag}@example.test`, currentPassword: PASSWORD }, user.token);
    const rows = await db.orm.public.AuditLog.where({ action: 'auth.login_identifier_change' }).all();
    expect(rows.length).toBeGreaterThan(0);
  });
});
