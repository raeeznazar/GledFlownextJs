import { describe, expect, it } from 'vitest';

import { deviceRegisterSchema, notificationListQuerySchema } from './schemas';

const validDevice = {
  pushToken: 'ExponentPushToken[abc_123-XYZ]',
  platform: 'android',
};

describe('notificationListQuerySchema', () => {
  it('applies defaults', () => {
    expect(notificationListQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      unreadOnly: false,
      sortOrder: 'desc',
    });
  });

  it('parses unreadOnly and sortOrder', () => {
    const parsed = notificationListQuerySchema.parse({
      unreadOnly: 'true',
      sortOrder: 'asc',
    });
    expect(parsed).toMatchObject({ unreadOnly: true, sortOrder: 'asc' });
  });

  it.each([
    { limit: '0' },
    { limit: '101' },
    { page: '0' },
    { unreadOnly: 'yes' },
    { sortOrder: 'up' },
  ])('rejects %o', query => {
    expect(notificationListQuerySchema.safeParse(query).success).toBe(false);
  });

  it('ignores a client-supplied userId', () => {
    const parsed = notificationListQuerySchema.parse({
      userId: 'someone-else',
    });
    expect(parsed).not.toHaveProperty('userId');
  });
});

describe('deviceRegisterSchema', () => {
  it('accepts a valid body and trims the device name', () => {
    expect(deviceRegisterSchema.parse({ ...validDevice, deviceName: '  Pixel  ' })).toMatchObject({
      deviceName: 'Pixel',
    });
  });

  it.each(['', 'not-a-token', 'ExponentPushToken[]', 'ExponentPushToken[a b]'])(
    'rejects push token %j',
    pushToken => {
      expect(deviceRegisterSchema.safeParse({ ...validDevice, pushToken }).success).toBe(false);
    },
  );

  it('rejects an unknown platform and a missing platform', () => {
    expect(deviceRegisterSchema.safeParse({ ...validDevice, platform: 'web' }).success).toBe(false);
    expect(deviceRegisterSchema.safeParse({ pushToken: validDevice.pushToken }).success).toBe(
      false,
    );
  });

  it('rejects unknown keys such as userId', () => {
    expect(deviceRegisterSchema.safeParse({ ...validDevice, userId: 'x' }).success).toBe(false);
  });
});
