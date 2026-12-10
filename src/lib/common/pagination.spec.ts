import { describe, expect, it } from 'vitest';

import { MAX_PAGE, PaginationQuery, offsetOf, paginate } from './pagination';

describe('PaginationQuery', () => {
  it('defaults to page 1, limit 20 and rejects out-of-range values', () => {
    expect(PaginationQuery.parse({})).toEqual({ page: 1, limit: 20 });
    expect(PaginationQuery.parse({ page: '3', limit: '100' })).toEqual({ page: 3, limit: 100 });
    expect(PaginationQuery.parse({ page: String(MAX_PAGE) }).page).toBe(MAX_PAGE);
    for (const bad of [{ page: '0' }, { limit: '0' }, { limit: '101' }, { page: '-1' }, { limit: 'x' }, { page: String(MAX_PAGE + 1) }]) {
      expect(PaginationQuery.safeParse(bad).success).toBe(false);
    }
  });
});

describe('paginate', () => {
  it('asks for the right window and builds meta', async () => {
    let seen = { offset: -1, limit: -1 };
    const { items, meta } = await paginate(
      { page: 2, limit: 10, sortBy: 'name', sortOrder: 'asc', appliedFilters: { status: 'active' } },
      async window => {
        seen = window;
        return { items: ['a'], total: 25 };
      },
    );
    expect(seen).toEqual({ offset: 10, limit: 10 });
    expect(items).toEqual(['a']);
    expect(meta).toEqual({
      page: 2, limit: 10, total: 25, totalPages: 3, hasNextPage: true,
      sortBy: 'name', sortOrder: 'asc', appliedFilters: { status: 'active' },
    });
  });

  it('reports one page and no next page for an empty result', async () => {
    const { meta } = await paginate({ page: 1, limit: 20 }, async () => ({ items: [], total: 0 }));
    expect(meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1, hasNextPage: false });
    expect(offsetOf(1, 20)).toBe(0);
  });
});
