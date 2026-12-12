import { and } from '@prisma/orm-postgres/orm-client';

import type { Models } from '@/prisma/contract';

import { orderByColumn, type TCondition, type TOrmHost } from '../common/db-helpers';

import type { TDeviceRegister, TNotificationListQuery } from './schemas';

export type TNotificationRow = Omit<Models.public_Notification, 'user'>;
export type TDeviceRow = Omit<Models.public_UserDevice, 'user'>;

// Every query below filters by `user_id` in SQL: ownership is enforced by the database
// query itself, never by comparing ids after the fact.

export async function listNotificationsPage(
  host: TOrmHost,
  userId: string,
  query: TNotificationListQuery,
): Promise<{ rows: TNotificationRow[]; total: number; unreadCount: number }> {
  const where = (row: {
    userId: { eq(v: string): TCondition };
    readAt: { isNull(): TCondition };
  }) =>
    query.unreadOnly ? and(row.userId.eq(userId), row.readAt.isNull()) : row.userId.eq(userId);
  const [rows, count, unread] = await Promise.all([
    host.orm.public.Notification.where(where)
      .orderBy(orderByColumn('createdAt', query.sortOrder))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit)
      .all(),
    host.orm.public.Notification.where(where).aggregate(a => ({
      total: a.count(),
    })),
    host.orm.public.Notification.where(n => and(n.userId.eq(userId), n.readAt.isNull())).aggregate(
      a => ({ total: a.count() }),
    ),
  ]);
  return { rows, total: count.total, unreadCount: unread.total };
}

/** Sets `read_at` only where it is still null, so the first read time is never overwritten. */
export async function markNotificationRead(
  host: TOrmHost,
  userId: string,
  notificationId: string,
  readAt: Date,
): Promise<void> {
  await host.orm.public.Notification.where(n =>
    and(n.id.eq(notificationId), n.userId.eq(userId), n.readAt.isNull()),
  ).updateAll({ readAt });
}

export function findOwnNotificationReadState(
  host: TOrmHost,
  userId: string,
  notificationId: string,
): Promise<{ id: string; readAt: Date | null } | null> {
  return host.orm.public.Notification.where(n => and(n.id.eq(notificationId), n.userId.eq(userId)))
    .select('id', 'readAt')
    .first();
}

/** One bulk UPDATE; returns the number of rows that changed. */
export const markAllNotificationsRead = (
  host: TOrmHost,
  userId: string,
  readAt: Date,
): Promise<number> =>
  host.orm.public.Notification.where(n =>
    and(n.userId.eq(userId), n.readAt.isNull()),
  ).updateAndCount({ readAt });

/**
 * Row lock on the user: concurrent registrations by one user queue here, so the device-limit
 * count below cannot be raced past.
 */
export async function lockUserForDeviceRegistration(host: TOrmHost, userId: string): Promise<void> {
  await host.orm.public.User.where({ id: userId }).forNoKeyUpdate().first();
}

export async function countActiveDevices(host: TOrmHost, userId: string): Promise<number> {
  const result = await host.orm.public.UserDevice.where(d =>
    and(d.userId.eq(userId), d.isActive.eq(true)),
  ).aggregate(a => ({ total: a.count() }));
  return result.total;
}

export const findDeviceByToken = (host: TOrmHost, pushToken: string): Promise<TDeviceRow | null> =>
  host.orm.public.UserDevice.where({ pushToken }).first();

/**
 * Atomic on the unique `push_token`: a concurrent duplicate registration updates the single
 * row instead of creating a second one. An existing token is moved to the caller, reactivated
 * and refreshed.
 */
export function upsertDevice(
  host: TOrmHost,
  userId: string,
  input: TDeviceRegister,
  now: Date,
): Promise<TDeviceRow> {
  const deviceName = input.deviceName ?? null;
  return host.orm.public.UserDevice.upsert({
    conflictOn: { pushToken: input.pushToken },
    create: {
      userId,
      pushToken: input.pushToken,
      platform: input.platform,
      deviceName,
      isActive: true,
      lastUsedAt: now,
    },
    update: {
      userId,
      platform: input.platform,
      deviceName,
      isActive: true,
      lastUsedAt: now,
    },
  });
}

/** Deactivates the caller's own device; `null` when it does not exist or is not theirs. */
export function deactivateOwnDevice(
  host: TOrmHost,
  userId: string,
  deviceId: string,
): Promise<TDeviceRow | null> {
  return host.orm.public.UserDevice.where(d => and(d.id.eq(deviceId), d.userId.eq(userId))).update({
    isActive: false,
  });
}
