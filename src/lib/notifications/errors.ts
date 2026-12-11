import { ApiError } from '../common/errors';

import { NotificationErrorCode } from './constants';

// Another user's record is reported as 404, never 403, so ids cannot be probed.
export const notificationNotFound = (): ApiError =>
  new ApiError(404, NotificationErrorCode.NotificationNotFound, 'Notification not found.');

export const deviceNotFound = (): ApiError =>
  new ApiError(404, NotificationErrorCode.DeviceNotFound, 'Device not found.');

export const deviceLimitReached = (limit: number): ApiError =>
  new ApiError(
    409,
    NotificationErrorCode.DeviceLimitReached,
    `At most ${limit} devices can be registered. Unregister one first.`,
  );
