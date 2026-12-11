import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invalidateDashboardSummaries } from '../dashboard/summary-cache';

import { cachedAnalytics } from './cache';
import { ANALYTICS_CACHE_TTL_MS, INSIGHTS_CACHE_TTL_MS } from './constants';

describe('cachedAnalytics', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invalidateDashboardSummaries();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('serves a hit within the TTL and recomputes after it (60 s)', async () => {
    const compute = vi.fn(async () => Math.random());
    const first = await cachedAnalytics('summary', ['a'], ANALYTICS_CACHE_TTL_MS, compute);
    vi.advanceTimersByTime(ANALYTICS_CACHE_TTL_MS - 1);
    expect(await cachedAnalytics('summary', ['a'], ANALYTICS_CACHE_TTL_MS, compute)).toBe(first);
    expect(compute).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2);
    await cachedAnalytics('summary', ['a'], ANALYTICS_CACHE_TTL_MS, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('insights live for 10 minutes', async () => {
    const compute = vi.fn(async () => 1);
    await cachedAnalytics('insights', ['a'], INSIGHTS_CACHE_TTL_MS, compute);
    vi.advanceTimersByTime(INSIGHTS_CACHE_TTL_MS - 1000);
    await cachedAnalytics('insights', ['a'], INSIGHTS_CACHE_TTL_MS, compute);
    expect(compute).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    await cachedAnalytics('insights', ['a'], INSIGHTS_CACHE_TTL_MS, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('different query parts never share an entry', async () => {
    const compute = vi.fn(async () => 1);
    await cachedAnalytics('summary', ['Asia/Kolkata', '2026-09'], ANALYTICS_CACHE_TTL_MS, compute);
    await cachedAnalytics('summary', ['UTC', '2026-09'], ANALYTICS_CACHE_TTL_MS, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('a transaction write (data-version bump) drops cached analytics', async () => {
    const compute = vi.fn(async () => 1);
    await cachedAnalytics('summary', ['a'], ANALYTICS_CACHE_TTL_MS, compute);
    invalidateDashboardSummaries();
    await cachedAnalytics('summary', ['a'], ANALYTICS_CACHE_TTL_MS, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });
});
