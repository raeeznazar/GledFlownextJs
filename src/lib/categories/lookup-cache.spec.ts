import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ categories: vi.fn(), subcategories: vi.fn() }));

vi.mock('@/prisma/db', () => {
  const query = (rows: () => Promise<unknown[]>) => ({
    where: () => ({ orderBy: () => ({ all: rows }) }),
  });
  return {
    db: {
      orm: {
        public: { Category: query(h.categories), Subcategory: query(h.subcategories) },
      },
    },
  };
});

import { LOOKUP_CACHE_TTL_MS } from './constants';
import { computeVersion, getCachedLookups, invalidateCategoryLookups } from './lookup-cache';

const cat = (id: string, sortOrder = 1): Record<string, unknown> => ({
  id,
  sortOrder,
  name: `Cat ${id}`,
});

beforeEach(() => {
  vi.useFakeTimers();
  invalidateCategoryLookups();
  h.categories.mockReset().mockResolvedValue([cat('a'), cat('b', 2)]);
  h.subcategories
    .mockReset()
    .mockResolvedValue([{ id: 's1', categoryId: 'a', name: 'Sub', sortOrder: 1 }]);
});
afterEach(() => vi.useRealTimers());

describe('lookup cache', () => {
  it('builds a flat tree with nested subcategories', async () => {
    const { categories, version } = await getCachedLookups();
    expect(categories.map(c => c.id)).toEqual(['a', 'b']);
    expect(categories[0]?.subcategories).toEqual([{ id: 's1', name: 'Sub', sortOrder: 1 }]);
    expect(version).toMatch(/^lk_[0-9a-f]{16}$/);
  });

  it('serves from cache until invalidated or the TTL passes', async () => {
    await getCachedLookups();
    await getCachedLookups();
    expect(h.categories).toHaveBeenCalledTimes(1);
    invalidateCategoryLookups();
    await getCachedLookups();
    expect(h.categories).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(LOOKUP_CACHE_TTL_MS + 1);
    await getCachedLookups();
    expect(h.categories).toHaveBeenCalledTimes(3);
  });

  it('version is content-derived and changes with the data', async () => {
    const first = (await getCachedLookups()).version;
    invalidateCategoryLookups();
    expect((await getCachedLookups()).version).toBe(first);
    invalidateCategoryLookups();
    h.categories.mockResolvedValue([cat('a'), cat('c', 2)]);
    expect((await getCachedLookups()).version).not.toBe(first);
    expect(computeVersion([])).toBe(computeVersion([]));
  });

  it('does not store a rebuild that finished after an invalidation', async () => {
    let release: (rows: unknown[]) => void = () => undefined;
    h.categories.mockReset().mockImplementationOnce(() => new Promise(r => (release = r)));
    const stale = getCachedLookups();
    await vi.advanceTimersByTimeAsync(0);
    invalidateCategoryLookups();
    release([cat('old')]);
    await stale;
    h.categories.mockResolvedValue([cat('new')]);
    expect((await getCachedLookups()).categories[0]?.id).toBe('new');
  });
});
