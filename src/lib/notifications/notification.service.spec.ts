import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  countActiveDevices: vi.fn(),
  lockUserForDeviceRegistration: vi.fn(),
  deactivateOwnDevice: vi.fn(),
  findDeviceByToken: vi.fn(),
  findOwnNotificationReadState: vi.fn(),
  listNotificationsPage: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  markNotificationRead: vi.fn(),
  upsertDevice: vi.fn(),
}));
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
const log = vi.hoisted(() => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

vi.mock('@/prisma/db', () => ({
  db: { transaction: (work: (tx: object) => unknown) => work({}) },
}));
vi.mock('./repository', () => repo);
vi.mock('../common/audit.service', () => audit);
vi.mock('../logger', () => log);

import type { IAuditContext } from '../common/audit.service';

import {
  listMyNotifications,
  markAllRead,
  markRead,
  registerDevice,
  unregisterDevice,
} from './notification.service';

const context: IAuditContext = {
  actorId: 'user-a',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const created = new Date('2026-12-10T10:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  repo.countActiveDevices.mockResolvedValue(0);
});

describe('listMyNotifications', () => {
  it('returns pagination meta plus the unread count', async () => {
    repo.listNotificationsPage.mockResolvedValue({
      rows: [],
      total: 45,
      unreadCount: 7,
    });
    const { meta } = await listMyNotifications('user-a', {
      page: 2,
      limit: 20,
      unreadOnly: false,
      sortOrder: 'desc',
    });
    expect(meta).toMatchObject({
      page: 2,
      total: 45,
      totalPages: 3,
      hasNextPage: true,
      unreadCount: 7,
    });
    expect(repo.listNotificationsPage).toHaveBeenCalledWith(
      expect.anything(),
      'user-a',
      expect.anything(),
    );
  });
});

describe('markRead', () => {
  it('returns the stored readAt without overwriting it', async () => {
    repo.findOwnNotificationReadState.mockResolvedValue({
      id: 'n1',
      readAt: created,
    });
    await expect(markRead('user-a', 'n1')).resolves.toEqual({
      id: 'n1',
      readAt: created.toISOString(),
    });
  });

  it("is a 404 when the notification is not the caller's", async () => {
    repo.findOwnNotificationReadState.mockResolvedValue(null);
    await expect(markRead('user-a', 'n1')).rejects.toMatchObject({
      status: 404,
      code: 'NOTIFICATION_NOT_FOUND',
    });
  });
});

describe('markAllRead', () => {
  it('returns the updated count', async () => {
    repo.markAllNotificationsRead.mockResolvedValue(5);
    await expect(markAllRead('user-a')).resolves.toEqual({ updatedCount: 5 });
  });
});

describe('registerDevice token reassignment', () => {
  const input = { pushToken: 'ExponentPushToken[moved]', platform: 'ios' as const };
  const row = { id: 'd9', platform: 'ios', isActive: true, createdAt: created, userId: 'user-a' };

  it('logs a warning (without the token) when a token moves from another user', async () => {
    repo.findDeviceByToken.mockResolvedValue({ ...row, userId: 'user-b' });
    repo.upsertDevice.mockResolvedValue(row);
    await registerDevice(context, input);
    expect(log.logger.warn).toHaveBeenCalledTimes(1);
    const [message, meta] = log.logger.warn.mock.calls[0] ?? [];
    expect(message).toMatch(/reassigned/i);
    expect(meta).toMatchObject({ deviceId: 'd9', fromUserId: 'user-b', toUserId: 'user-a' });
    expect(JSON.stringify(meta)).not.toContain('ExponentPushToken');
  });

  it('does not warn for a first registration or a refresh by the same user', async () => {
    repo.upsertDevice.mockResolvedValue(row);
    repo.findDeviceByToken.mockResolvedValue(null);
    await registerDevice(context, input);
    repo.findDeviceByToken.mockResolvedValue(row);
    await registerDevice(context, input);
    expect(log.logger.warn).not.toHaveBeenCalled();
  });
});

describe('registerDevice device limit', () => {
  const input = { pushToken: 'ExponentPushToken[new]', platform: 'ios' as const };
  const row = { id: 'd9', platform: 'ios', isActive: true, createdAt: created, userId: 'user-a' };

  it('refuses a new device once the user holds the maximum', async () => {
    repo.findDeviceByToken.mockResolvedValue(null);
    repo.countActiveDevices.mockResolvedValue(10);
    await expect(registerDevice(context, input)).rejects.toMatchObject({
      status: 409,
      code: 'DEVICE_LIMIT_REACHED',
    });
    expect(repo.upsertDevice).not.toHaveBeenCalled();
  });

  it('still lets the user refresh a device they already hold at the limit', async () => {
    repo.findDeviceByToken.mockResolvedValue(row);
    repo.countActiveDevices.mockResolvedValue(10);
    repo.upsertDevice.mockResolvedValue(row);
    await expect(registerDevice(context, input)).resolves.toMatchObject({ id: 'd9' });
  });

  it('counts a token taken over from another user against the caller', async () => {
    repo.findDeviceByToken.mockResolvedValue({ ...row, userId: 'user-b' });
    repo.countActiveDevices.mockResolvedValue(10);
    await expect(registerDevice(context, input)).rejects.toMatchObject({
      code: 'DEVICE_LIMIT_REACHED',
    });
  });

  it('locks the user before counting so concurrent registrations queue', async () => {
    repo.findDeviceByToken.mockResolvedValue(null);
    repo.upsertDevice.mockResolvedValue(row);
    await registerDevice(context, input);
    expect(repo.lockUserForDeviceRegistration.mock.invocationCallOrder[0]).toBeLessThan(
      repo.countActiveDevices.mock.invocationCallOrder[0] ?? Infinity,
    );
  });
});

describe('registerDevice', () => {
  const input = {
    pushToken: 'ExponentPushToken[abc]',
    platform: 'android' as const,
  };
  const row = {
    id: 'd1',
    platform: 'android',
    isActive: true,
    createdAt: created,
    userId: 'user-a',
  };

  it('audits a first registration without the token', async () => {
    repo.findDeviceByToken.mockResolvedValue(null);
    repo.upsertDevice.mockResolvedValue(row);
    const dto = await registerDevice(context, input);
    expect(dto).not.toHaveProperty('pushToken');
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({ action: 'device.registered', changes: null }),
    );
    expect(JSON.stringify(audit.recordAudit.mock.calls)).not.toContain('abc');
  });

  it('audits a token moving from another user as a reassignment', async () => {
    repo.findDeviceByToken.mockResolvedValue({ ...row, userId: 'user-b' });
    repo.upsertDevice.mockResolvedValue(row);
    await registerDevice(context, input);
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({ action: 'device.reassigned' }),
    );
  });
});

describe('unregisterDevice', () => {
  it('is a 404 for a device the caller does not own', async () => {
    repo.deactivateOwnDevice.mockResolvedValue(null);
    await expect(unregisterDevice(context, 'd1')).rejects.toMatchObject({
      status: 404,
      code: 'DEVICE_NOT_FOUND',
    });
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('returns null on success', async () => {
    repo.deactivateOwnDevice.mockResolvedValue({ id: 'd1', platform: 'ios' });
    await expect(unregisterDevice(context, 'd1')).resolves.toBeNull();
  });
});
