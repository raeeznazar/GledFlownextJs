import { describe, expect, it } from 'vitest';

import { toDeviceDto, toNotificationDto } from './mapper';

describe('toNotificationDto', () => {
  it('serialises dates and defaults missing data to null', () => {
    const dto = toNotificationDto({
      id: 'n1',
      type: 'example',
      title: 'T',
      message: 'M',
      data: undefined,
      readAt: null,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    });
    expect(dto).toEqual({
      id: 'n1',
      type: 'example',
      title: 'T',
      message: 'M',
      data: null,
      readAt: null,
      createdAt: '2026-12-10T10:00:00.000Z',
    });
  });
});

describe('toDeviceDto', () => {
  it('never exposes the push token', () => {
    const dto = toDeviceDto({
      id: 'd1',
      platform: 'ios',
      isActive: true,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
      pushToken: 'ExponentPushToken[secret]',
    } as never);
    expect(JSON.stringify(dto)).not.toContain('secret');
    expect(Object.keys(dto)).toEqual(['id', 'platform', 'isActive', 'createdAt']);
  });
});
