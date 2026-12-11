/** Shared constants for the Notifications module (spec section NTF, Phase 2, decision D-36). */

export const DevicePlatform = { Ios: 'ios', Android: 'android' } as const;
export type TDevicePlatform = (typeof DevicePlatform)[keyof typeof DevicePlatform];

export const NotificationErrorCode = {
  NotificationNotFound: 'NOTIFICATION_NOT_FOUND',
  DeviceNotFound: 'DEVICE_NOT_FOUND',
  DeviceLimitReached: 'DEVICE_LIMIT_REACHED',
} as const;

// Dotted lowercase, matching the existing audit convention. Push tokens are never recorded.
export const DeviceAuditAction = {
  Registered: 'device.registered',
  Reassigned: 'device.reassigned',
  Unregistered: 'device.unregistered',
} as const;

export const DEVICE_AUDIT_ENTITY = 'device';

/** `ExponentPushToken[...]` or `ExpoPushToken[...]`; the inner part is opaque to us. */
export const EXPO_PUSH_TOKEN_PATTERN = /^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{1,200}\]$/;
export const MAX_PUSH_TOKEN_LENGTH = 255;
export const MAX_DEVICE_NAME_LENGTH = 120;
