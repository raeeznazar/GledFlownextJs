import { describe, expect, it, vi } from 'vitest';

import type { TOrmHost } from '../common/db-helpers';

import { DayClosingErrorCode } from './constants';
import { assertBusinessDayOpen } from './guard';

const hostWith = (first: ReturnType<typeof vi.fn>): TOrmHost =>
  ({
    orm: { public: { DayClosing: { where: vi.fn(() => ({ first })) } } },
  }) as unknown as TOrmHost;

describe('assertBusinessDayOpen', () => {
  it('passes when the business day has no closing', async () => {
    const first = vi.fn().mockResolvedValue(null);
    await expect(
      assertBusinessDayOpen(hostWith(first), new Date('2026-12-10T10:00:00Z'), 'UTC'),
    ).resolves.toBeUndefined();
  });

  it('rejects with 409 DAY_CLOSED when the day is closed', async () => {
    const first = vi.fn().mockResolvedValue({ id: 'dc-1' });
    await expect(
      assertBusinessDayOpen(hostWith(first), new Date('2026-12-10T10:00:00Z'), 'UTC'),
    ).rejects.toMatchObject({ status: 409, code: DayClosingErrorCode.DayClosed });
  });

  it('resolves the day in the business timezone, not UTC', async () => {
    const first = vi.fn().mockResolvedValue(null);
    const host = hostWith(first);
    // 20:00Z on 12-10 is already 01:30 on 12-11 in Asia/Kolkata.
    await assertBusinessDayOpen(host, new Date('2026-12-10T20:00:00Z'), 'Asia/Kolkata');
    expect(host.orm.public.DayClosing.where).toHaveBeenCalledWith({ closingDate: '2026-12-11' });
  });
});
