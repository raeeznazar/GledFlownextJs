import { db } from '@/prisma/db';

import type { IAuditContext } from '../common/audit.service';
import { recordAudit } from '../common/audit.service';
import { readNotificationConfig } from '../common/config';
import { paginate, type IPageMeta } from '../common/pagination';
import { logger } from '../logger';

import { DEVICE_AUDIT_ENTITY, DeviceAuditAction } from './constants';
import { deviceLimitReached, deviceNotFound, notificationNotFound } from './errors';
import { toDeviceDto, toNotificationDto, type IDeviceDto, type INotificationDto } from './mapper';
import {
  countActiveDevices,
  deactivateOwnDevice,
  findDeviceByToken,
  findOwnNotificationReadState,
  listNotificationsPage,
  lockUserForDeviceRegistration,
  markAllNotificationsRead,
  markNotificationRead,
  upsertDevice,
} from './repository';
import type { TDeviceRegister, TNotificationListQuery } from './schemas';

// ---- NTF-01 ---------------------------------------------------------------------------------

export async function listMyNotifications(
  userId: string,
  query: TNotificationListQuery,
): Promise<{ items: INotificationDto[]; meta: IPageMeta }> {
  const page = await listNotificationsPage(db, userId, query);
  const { items, meta } = await paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy: 'createdAt',
      sortOrder: query.sortOrder,
      appliedFilters: { unreadOnly: query.unreadOnly },
    },
    async () => ({ items: page.rows.map(toNotificationDto), total: page.total }),
  );
  return { items, meta: { ...meta, unreadCount: page.unreadCount } };
}

// ---- NTF-02 ---------------------------------------------------------------------------------

/** Idempotent: an already-read notification keeps its original `readAt`. */
export function markRead(
  userId: string,
  notificationId: string,
): Promise<{ id: string; readAt: string | null }> {
  return db.transaction(async tx => {
    await markNotificationRead(tx, userId, notificationId, new Date());
    const state = await findOwnNotificationReadState(tx, userId, notificationId);
    if (!state) {
      throw notificationNotFound();
    }
    return {
      id: state.id,
      readAt: state.readAt ? state.readAt.toISOString() : null,
    };
  });
}

// ---- NTF-03 ---------------------------------------------------------------------------------

export async function markAllRead(userId: string): Promise<{ updatedCount: number }> {
  return {
    updatedCount: await markAllNotificationsRead(db, userId, new Date()),
  };
}

// ---- NTF-04 ---------------------------------------------------------------------------------

/**
 * Policy (spec silent): a push token identifies one physical install, so it is unique across
 * the database. Registering a token that already exists moves it to the caller, reactivates it
 * and refreshes `last_used_at`; no second row is ever created. A takeover is audited. A user
 * may hold at most NOTIFICATIONS_MAX_DEVICES_PER_USER active devices (checked under a row lock).
 */
export function registerDevice(audit: IAuditContext, input: TDeviceRegister): Promise<IDeviceDto> {
  return db.transaction(async tx => {
    await lockUserForDeviceRegistration(tx, audit.actorId);
    const existing = await findDeviceByToken(tx, input.pushToken);
    // Refreshing a device the caller already holds never counts against the limit.
    const isNewForCaller =
      existing === null || existing.userId !== audit.actorId || !existing.isActive;
    if (isNewForCaller) {
      const { maxDevicesPerUser } = readNotificationConfig();
      if ((await countActiveDevices(tx, audit.actorId)) >= maxDevicesPerUser) {
        throw deviceLimitReached(maxDevicesPerUser);
      }
    }
    const device = await upsertDevice(tx, audit.actorId, input, new Date());
    const isReassigned = existing !== null && existing.userId !== audit.actorId;
    if (isReassigned) {
      // A push token moving between accounts is rare (shared or resold device) and security
      // relevant: leave a trace beyond the audit row. Never log the token itself.
      logger.warn('Push token reassigned to another user', {
        deviceId: device.id,
        fromUserId: existing.userId,
        toUserId: audit.actorId,
        requestId: audit.requestId,
      });
    }
    // Audit rows never carry the push token, only the device id and platform.
    await recordAudit(tx, audit, {
      action: isReassigned ? DeviceAuditAction.Reassigned : DeviceAuditAction.Registered,
      entityType: DEVICE_AUDIT_ENTITY,
      entityId: device.id,
      entityLabel: null,
      metadata: { platform: device.platform },
      changes: isReassigned ? { userId: { old: existing.userId, new: audit.actorId } } : null,
    });
    return toDeviceDto(device);
  });
}

// ---- NTF-05 ---------------------------------------------------------------------------------

/**
 * Retention policy (spec silent): the row is deactivated, not deleted, so history and the
 * unique token are kept. Idempotent: repeating it on an own, already inactive device succeeds.
 * Unknown ids and other users' devices are both a 404.
 */
export function unregisterDevice(audit: IAuditContext, deviceId: string): Promise<null> {
  return db.transaction(async tx => {
    const device = await deactivateOwnDevice(tx, audit.actorId, deviceId);
    if (!device) {
      throw deviceNotFound();
    }
    await recordAudit(tx, audit, {
      action: DeviceAuditAction.Unregistered,
      entityType: DEVICE_AUDIT_ENTITY,
      entityId: device.id,
      entityLabel: null,
      metadata: { platform: device.platform },
    });
    return null;
  });
}
