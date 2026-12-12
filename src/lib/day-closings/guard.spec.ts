import { describe, expect, it, vi } from 'vitest';

import type { TDayLockHost } from './guard';

import { DayClosingErrorCode } from './constants';
import { assertBusinessDayOpen, lockBusinessDay } from './guard';

const sqlText = (strings: TemplateStringsArray): string => strings.join('?');

const hostWith = (first: ReturnType<typeof vi.fn>): TDayLockHost => {
  const built = { returnsRow: vi.fn(() => ({ build: vi.fn(() => 'built') })) };
  return {
    orm: { public: { DayClosing: { where: vi.fn(() => ({ first })) } } },
    raw: { sql: vi.fn((strings: TemplateStringsArray) => ({ text: sqlText(strings), ...built })) },
    query: vi.fn().mockResolvedValue([]),
  } as unknown as TDayLockHost;
};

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

describe('day lock', () => {
  it('takes the shared lock for the business day before reading the closing', async () => {
    const first = vi.fn().mockResolvedValue(null);
    const host = hostWith(first);
    await assertBusinessDayOpen(host, new Date('2026-12-10T10:00:00Z'), 'UTC');
    const sql = host.raw.sql as unknown as ReturnType<typeof vi.fn>;
    const [strings, key] = sql.mock.calls[0] ?? [];
    expect(sqlText(strings as TemplateStringsArray)).toContain('pg_advisory_xact_lock_shared');
    expect(key).toBe('day-closing:2026-12-10');
    expect(host.query).toHaveBeenCalledTimes(1);
  });

  it('still takes the lock when the day turns out to be closed', async () => {
    const first = vi.fn().mockResolvedValue({ id: 'dc-1' });
    const host = hostWith(first);
    await expect(
      assertBusinessDayOpen(host, new Date('2026-12-10T10:00:00Z'), 'UTC'),
    ).rejects.toMatchObject({ status: 409 });
    expect(host.query).toHaveBeenCalledTimes(1);
  });

  it('takes the exclusive lock for closeDay', async () => {
    const host = hostWith(vi.fn());
    await lockBusinessDay(host, '2026-12-10', 'exclusive');
    const [strings] = (host.raw.sql as unknown as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    const text = sqlText(strings as TemplateStringsArray);
    expect(text).toContain('pg_advisory_xact_lock(');
    expect(text).not.toContain('_shared');
  });
});
