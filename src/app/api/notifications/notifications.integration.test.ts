import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { selectIntegrationSuite } from '@/lib/common/test-db-guard';
import { db } from '@/prisma/db';

import { DELETE as unregister } from '../devices/[deviceId]/route';
import { POST as register } from '../devices/route';

import { POST as markOne } from './[notificationId]/read/route';
import { POST as markAll } from './read-all/route';
import { GET as list } from './route';

import type { TTestJson } from '@/lib/common/test-json';

// Integration: real database + real JWT sessions. Skips unless the DB name ends with "_test".
const SUITE = selectIntegrationSuite('notifications', process.env['DATABASE_URL'] ?? '', describe);

interface IResult {
  readonly status: number;
  readonly json: TTestJson;
}
type THandler = (req: NextRequest, ctx: never) => Promise<Response>;

async function call(
  handler: THandler,
  method: string,
  options: {
    token?: string;
    body?: unknown;
    query?: string;
    params?: Record<string, string>;
  },
): Promise<IResult> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (options.token) {
    headers['authorization'] = `Bearer ${options.token}`;
  }
  const req = new NextRequest(`http://localhost/api/notifications${options.query ?? ''}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const res = await handler(req, {
    params: Promise.resolve(options.params ?? {}),
  } as never);
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

SUITE('Notifications & devices API (NTF-01..05)', () => {
  const tag = randomUUID().slice(0, 8);
  let tokenA = '';
  let tokenB = '';
  let userA = '';
  let userB = '';

  async function makeUser(label: string): Promise<[string, string]> {
    const orm = db.orm.public;
    const role = await orm.Role.where({ name: 'Staff' }).first();
    if (!role) {
      throw new Error('role Staff missing; run npm run seed against the test database');
    }
    const user = await orm.User.create({
      name: `${label} ${tag}`,
      email: `${label}-${tag}@example.test`,
      passwordHash: await hashPassword('Passw0rd!x'),
      roleId: role.id,
    });
    const session = await orm.Session.create({
      userId: user.id,
      tokenHash: randomUUID(),
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const { token } = await signAccessToken({
      userId: user.id,
      sessionId: session.id,
      permissionsVersion: user.permissionsVersion,
    });
    return [token, user.id];
  }

  const seed = async (userId: string, count: number, readCount = 0): Promise<string[]> => {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const row = await db.orm.public.Notification.create({
        userId,
        type: 'test',
        title: `Title ${i}`,
        message: `Message ${i}`,
        readAt: i < readCount ? new Date('2026-01-01T00:00:00.000Z') : null,
      });
      ids.push(row.id);
    }
    return ids;
  };
  const newToken = (): string => `ExponentPushToken[${randomUUID()}]`;
  const reg = (token: string, body: unknown): Promise<IResult> =>
    call(register as THandler, 'POST', { token, body });
  const unreg = (token: string | undefined, id: string): Promise<IResult> =>
    call(unregister as THandler, 'DELETE', { token, params: { deviceId: id } });

  beforeAll(async () => {
    [tokenA, userA] = await makeUser('ntf-a');
    [tokenB, userB] = await makeUser('ntf-b');
  });

  describe('authentication', () => {
    it('returns 401 on every endpoint without a token', async () => {
      const id = randomUUID();
      const results = await Promise.all([
        call(list as THandler, 'GET', {}),
        call(markOne as THandler, 'POST', { params: { notificationId: id } }),
        call(markAll as THandler, 'POST', {}),
        call(register as THandler, 'POST', { body: {} }),
        unreg(undefined, id),
      ]);
      expect(results.map(r => r.status)).toEqual([401, 401, 401, 401, 401]);
    });
  });

  describe('NTF-01 list', () => {
    it("returns only the caller's notifications with paging meta and unread count", async () => {
      await seed(userA, 3, 1);
      await seed(userB, 2);
      const res = await call(list as THandler, 'GET', {
        token: tokenA,
        query: '?limit=2',
      });
      expect(res.status).toBe(200);
      expect(res.json.data).toHaveLength(2);
      expect(res.json.meta).toMatchObject({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasNextPage: true,
        unreadCount: 2,
      });
      const ownIds = (await db.orm.public.Notification.where({ userId: userA }).all()).map(
        n => n.id,
      );
      expect(res.json.data.every((n: { id: string }) => ownIds.includes(n.id))).toBe(true);
    });

    it('does not let a userId query parameter change ownership', async () => {
      const res = await call(list as THandler, 'GET', {
        token: tokenA,
        query: `?userId=${userB}`,
      });
      expect(res.json.meta.total).toBe(3);
    });

    it('filters unread only and orders newest first by default', async () => {
      const unread = await call(list as THandler, 'GET', {
        token: tokenA,
        query: '?unreadOnly=true',
      });
      expect(unread.json.data.every((n: { readAt: string | null }) => n.readAt === null)).toBe(
        true,
      );
      expect(unread.json.meta.total).toBe(2);
      const dates: string[] = (
        await call(list as THandler, 'GET', { token: tokenA })
      ).json.data.map((n: { createdAt: string }) => n.createdAt);
      expect([...dates].sort().reverse()).toEqual(dates);
    });

    it('returns 400 for invalid query parameters', async () => {
      for (const query of ['?limit=101', '?page=0', '?unreadOnly=maybe', '?sortOrder=up']) {
        expect((await call(list as THandler, 'GET', { token: tokenA, query })).status).toBe(400);
      }
    });
  });

  describe('NTF-02 mark one read', () => {
    it('is idempotent and keeps the first read time', async () => {
      const [id] = await seed(userA, 1);
      const first = await call(markOne as THandler, 'POST', {
        token: tokenA,
        params: { notificationId: id as string },
      });
      const second = await call(markOne as THandler, 'POST', {
        token: tokenA,
        params: { notificationId: id as string },
      });
      expect(first.status).toBe(200);
      expect(first.json.data.readAt).not.toBeNull();
      expect(second.json.data.readAt).toBe(first.json.data.readAt);
    });

    it("cannot mark another user's notification (404, left unread)", async () => {
      const [id] = await seed(userB, 1);
      const res = await call(markOne as THandler, 'POST', {
        token: tokenA,
        params: { notificationId: id as string },
      });
      expect(res.status).toBe(404);
      const row = await db.orm.public.Notification.where({
        id: id as string,
      }).first();
      expect(row?.readAt).toBeNull();
    });

    it('returns 422 for a malformed id and 404 for an unknown one', async () => {
      const bad = await call(markOne as THandler, 'POST', {
        token: tokenA,
        params: { notificationId: 'nope' },
      });
      expect(bad.status).toBe(422);
      const missing = await call(markOne as THandler, 'POST', {
        token: tokenA,
        params: { notificationId: randomUUID() },
      });
      expect(missing.status).toBe(404);
    });
  });

  describe('NTF-03 mark all read', () => {
    it("updates only the caller's unread rows", async () => {
      const [mine, theirs] = await Promise.all([
        db.orm.public.Notification.where({ userId: userA, readAt: null }).all(),
        db.orm.public.Notification.where({ userId: userB, readAt: null }).all(),
      ]);
      const res = await call(markAll as THandler, 'POST', { token: tokenA });
      expect(res.json.data.updatedCount).toBe(mine.length);
      const after = await db.orm.public.Notification.where({
        userId: userB,
        readAt: null,
      }).all();
      expect(after).toHaveLength(theirs.length);
      const again = await call(markAll as THandler, 'POST', { token: tokenA });
      expect(again.json.data.updatedCount).toBe(0);
    });
  });

  describe('NTF-04 register device', () => {
    it('creates a device without echoing the token', async () => {
      const pushToken = newToken();
      const res = await reg(tokenA, {
        pushToken,
        platform: 'android',
        deviceName: 'Pixel',
      });
      expect(res.status).toBe(201);
      expect(res.json.data).toMatchObject({
        platform: 'android',
        isActive: true,
      });
      expect(JSON.stringify(res.json)).not.toContain(pushToken);
    });

    it('does not create a duplicate row for the same token', async () => {
      const pushToken = newToken();
      const first = await reg(tokenA, { pushToken, platform: 'ios' });
      const second = await reg(tokenA, { pushToken, platform: 'ios' });
      expect(second.json.data.id).toBe(first.json.data.id);
      const rows = await db.orm.public.UserDevice.where({ pushToken }).all();
      expect(rows).toHaveLength(1);
    });

    it('moves a token to the new caller and reactivates it', async () => {
      const pushToken = newToken();
      const first = await reg(tokenA, { pushToken, platform: 'ios' });
      await unreg(tokenA, first.json.data.id);
      const moved = await reg(tokenB, { pushToken, platform: 'android' });
      expect(moved.json.data).toMatchObject({
        id: first.json.data.id,
        isActive: true,
      });
      const row = await db.orm.public.UserDevice.where({ pushToken }).first();
      expect(row?.userId).toBe(userB);
    });

    it('refuses a device over the per-user limit but lets an existing one refresh', async () => {
      const [tokenC] = await makeUser('ntf-c');
      const previous = process.env['NOTIFICATIONS_MAX_DEVICES_PER_USER'];
      process.env['NOTIFICATIONS_MAX_DEVICES_PER_USER'] = '2';
      try {
        const first = newToken();
        expect((await reg(tokenC, { pushToken: first, platform: 'ios' })).status).toBe(201);
        expect((await reg(tokenC, { pushToken: newToken(), platform: 'ios' })).status).toBe(201);
        const refused = await reg(tokenC, { pushToken: newToken(), platform: 'ios' });
        expect([refused.status, refused.json.error.code]).toEqual([409, 'DEVICE_LIMIT_REACHED']);
        expect((await reg(tokenC, { pushToken: first, platform: 'ios' })).status).toBe(201);
      } finally {
        if (previous === undefined) {
          delete process.env['NOTIFICATIONS_MAX_DEVICES_PER_USER'];
        } else {
          process.env['NOTIFICATIONS_MAX_DEVICES_PER_USER'] = previous;
        }
      }
    });

    it('returns 422 for invalid bodies', async () => {
      const bodies = [
        {},
        { pushToken: 'bad', platform: 'ios' },
        { pushToken: newToken(), platform: 'web' },
        { pushToken: newToken(), platform: 'ios', userId: userB },
      ];
      for (const body of bodies) {
        expect((await reg(tokenA, body)).status).toBe(422);
      }
    });
  });

  describe('NTF-05 unregister device', () => {
    it("deactivates the caller's device and is safe to repeat", async () => {
      const created = await reg(tokenA, {
        pushToken: newToken(),
        platform: 'ios',
      });
      const id: string = created.json.data.id;
      const first = await unreg(tokenA, id);
      const second = await unreg(tokenA, id);
      expect([first.status, second.status]).toEqual([200, 200]);
      expect(first.json.data).toBeNull();
      const row = await db.orm.public.UserDevice.where({ id }).first();
      expect(row?.isActive).toBe(false);
    });

    it("cannot unregister another user's device (404, still active)", async () => {
      const created = await reg(tokenB, {
        pushToken: newToken(),
        platform: 'ios',
      });
      const id: string = created.json.data.id;
      expect((await unreg(tokenA, id)).status).toBe(404);
      const row = await db.orm.public.UserDevice.where({ id }).first();
      expect(row?.isActive).toBe(true);
    });

    it('returns 422 for a malformed id', async () => {
      expect((await unreg(tokenA, 'nope')).status).toBe(422);
    });
  });
});
