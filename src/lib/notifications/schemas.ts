import { z } from 'zod';

import { SortOrder, paginationFields, sortOrderField } from '../common/pagination';
import { parseQuery } from '../common/validation';

import {
  DevicePlatform,
  EXPO_PUSH_TOKEN_PATTERN,
  MAX_DEVICE_NAME_LENGTH,
  MAX_PUSH_TOKEN_LENGTH,
} from './constants';

/** Query booleans arrive as strings; only `true` and `false` are accepted. */
const booleanParam = z.enum(['true', 'false']).transform(value => value === 'true');

// `userId` is deliberately not a field: ownership always comes from the verified JWT.
export const notificationListQuerySchema = z.object({
  ...paginationFields,
  unreadOnly: booleanParam.default(false),
  sortOrder: sortOrderField.default(SortOrder.Desc),
});

/** Strict: userId, isActive and every other unknown key are rejected rather than ignored. */
export const deviceRegisterSchema = z.strictObject({
  pushToken: z.string().trim().max(MAX_PUSH_TOKEN_LENGTH).regex(EXPO_PUSH_TOKEN_PATTERN),
  platform: z.enum([DevicePlatform.Ios, DevicePlatform.Android]),
  deviceName: z.string().trim().min(1).max(MAX_DEVICE_NAME_LENGTH).nullish(),
});

export type TNotificationListQuery = z.output<typeof notificationListQuerySchema>;
export type TDeviceRegister = z.output<typeof deviceRegisterSchema>;

export const parseNotificationListQuery = (params: URLSearchParams): TNotificationListQuery =>
  parseQuery(notificationListQuerySchema, params);
