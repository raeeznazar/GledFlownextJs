import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SUMMARY_CACHE_MAX_ENTRIES, SUMMARY_CACHE_TTL_MS } from './constants';
import {
  cachedSummary,
  invalidateDashboardSummaries,
  invalidatingSummaries,
  summaryCacheKey,
  summaryCacheSize,
} from './summary-cache';

const parts = {
  userId: 'u1',
  date: '2026-09-23',
  compare: 'previous_day',
  scope: 'all',
  financials: true,
  timeZone: 'Asia/Kolkata',
};

beforeEach(() => {
  invalidateDashboardSummaries();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('summaryCacheKey', () => {
  it('differs by user, view shape, query and timezone', () => {
    const base = summaryCacheKey(parts);
    const variants = [
      { userId: 'u2' },
      { date: '2026-09-22' },
      { compare: 'none' },
      { scope: 'own' },
      { financials: false },
      { timeZone: 'UTC' },
    ];
    for (const variant of variants) {
      expect(summaryCacheKey({ ...parts, ...variant }), JSON.stringify(variant)).not.toBe(base);
    }
    expect(summaryCacheKey({ ...parts })).toBe(base);
  });
});

describe('cachedSummary', () => {
  it('serves a hit until the TTL expires', async () => {
    const compute = vi.fn().mockResolvedValue({ n: 1 });
    await cachedSummary('k', compute);
    await cachedSummary('k', compute);
    expect(compute).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SUMMARY_CACHE_TTL_MS + 1);
    await cachedSummary('k', compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('de-duplicates concurrent identical requests and clears in-flight on failure', async () => {
    let release: (value: number) => void = () => undefined;
    const compute = vi.fn(() => new Promise<number>(resolve => (release = resolve)));
    const a = cachedSummary('k', compute);
    const b = cachedSummary('k', compute);
    expect(compute).toHaveBeenCalledTimes(1);
    release(7);
    await expect(Promise.all([a, b])).resolves.toEqual([7, 7]);

    const failing = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(1);
    await expect(cachedSummary('f', failing)).rejects.toThrow('boom');
    await expect(cachedSummary('f', failing)).resolves.toBe(1);
  });

  it('evicts the least recently used entry, not everything', async () => {
    for (let i = 0; i < SUMMARY_CACHE_MAX_ENTRIES; i += 1) {
      await cachedSummary(`k${i}`, () => Promise.resolve(i));
    }
    // Touch k0 so k1 becomes the oldest.
    await cachedSummary('k0', () => Promise.resolve(-1));
    await cachedSummary('extra', () => Promise.resolve(0));
    expect(summaryCacheSize()).toBe(SUMMARY_CACHE_MAX_ENTRIES);
    const again = vi.fn().mockResolvedValue(9);
    await cachedSummary('k0', again);
    await cachedSummary('k2', again);
    expect(again).not.toHaveBeenCalled();
    await cachedSummary('k1', again);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('does not store a computation that raced with an invalidation', async () => {
    let release: (value: number) => void = () => undefined;
    const slow = cachedSummary('k', () => new Promise<number>(resolve => (release = resolve)));
    invalidateDashboardSummaries();
    release(1);
    await slow;
    expect(summaryCacheSize()).toBe(0);
    const fresh = vi.fn().mockResolvedValue(2);
    await expect(cachedSummary('k', fresh)).resolves.toBe(2);
  });
});

describe('invalidatingSummaries', () => {
  it('drops cached entries after the wrapped write succeeds', async () => {
    await cachedSummary('k', async () => 1);
    expect(summaryCacheSize()).toBe(1);
    const write = invalidatingSummaries(async (value: number) => value * 2);
    await expect(write(21)).resolves.toBe(42);
    expect(summaryCacheSize()).toBe(0);
  });

  it('keeps the cache when the write fails', async () => {
    await cachedSummary('k', async () => 1);
    const write = invalidatingSummaries(async () => {
      throw new Error('rolled back');
    });
    await expect(write()).rejects.toThrow('rolled back');
    expect(summaryCacheSize()).toBe(1);
  });
});
