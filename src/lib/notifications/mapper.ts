import type { TDevicePlatform } from './constants';

export interface INotificationRow {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly message: string;
  readonly data: unknown;
  readonly readAt: Date | null;
  readonly createdAt: Date;
}

export interface INotificationDto {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly message: string;
  readonly data: unknown;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface IDeviceRow {
  readonly id: string;
  readonly platform: string;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

/** The push token is intentionally absent: it is never returned to any client. */
export interface IDeviceDto {
  readonly id: string;
  readonly platform: TDevicePlatform;
  readonly isActive: boolean;
  readonly createdAt: string;
}

export const toNotificationDto = (row: INotificationRow): INotificationDto => ({
  id: row.id,
  type: row.type,
  title: row.title,
  message: row.message,
  data: row.data ?? null,
  readAt: row.readAt ? row.readAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
});

export const toDeviceDto = (row: IDeviceRow): IDeviceDto => ({
  id: row.id,
  platform: row.platform as TDevicePlatform,
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
});
