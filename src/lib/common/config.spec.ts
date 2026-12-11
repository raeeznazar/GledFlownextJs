import { describe, expect, it } from 'vitest';

import { CONFIG_DEFAULTS, readNotificationConfig } from './config';

describe('readNotificationConfig', () => {
  it('defaults the device limit when unset', () => {
    expect(readNotificationConfig({}).maxDevicesPerUser).toBe(CONFIG_DEFAULTS.maxDevicesPerUser);
  });

  it('reads a positive integer override', () => {
    expect(
      readNotificationConfig({ NOTIFICATIONS_MAX_DEVICES_PER_USER: '3' }).maxDevicesPerUser,
    ).toBe(3);
  });

  it.each(['0', '-2', '2.5', 'abc', ''])('falls back to the default for %j', raw => {
    expect(
      readNotificationConfig({ NOTIFICATIONS_MAX_DEVICES_PER_USER: raw }).maxDevicesPerUser,
    ).toBe(CONFIG_DEFAULTS.maxDevicesPerUser);
  });
});
