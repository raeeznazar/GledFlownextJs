import { describe, expect, it } from 'vitest';

import { itemCreateSchema, itemListQuerySchema, itemUpdateSchema, parseItemListQuery } from './schemas';

const CAT = '11111111-1111-4111-8111-111111111111';
const valid = { name: ' Print ', itemType: 'service', categoryId: CAT, defaultPrice: '10.50' };

describe('item create/update schemas', () => {
  it('trims the name and enforces 2-100 characters', () => {
    expect(itemCreateSchema.parse(valid).name).toBe('Print');
    expect(itemCreateSchema.safeParse({ ...valid, name: 'a' }).success).toBe(false);
    expect(itemCreateSchema.safeParse({ ...valid, name: 'x'.repeat(101) }).success).toBe(false);
  });
  it('validates price, itemType and category uuid', () => {
    expect(itemCreateSchema.safeParse({ ...valid, defaultPrice: '-1' }).success).toBe(false);
    expect(itemCreateSchema.safeParse({ ...valid, defaultPrice: '1.234' }).success).toBe(false);
    expect(itemCreateSchema.safeParse({ ...valid, itemType: 'bundle' }).success).toBe(false);
    expect(itemCreateSchema.safeParse({ ...valid, categoryId: 'nope' }).success).toBe(false);
  });
  it('rejects unknown keys (status, standardCost, id)', () => {
    for (const key of ['status', 'standardCost', 'id', 'createdById']) {
      expect(itemCreateSchema.safeParse({ ...valid, [key]: 'x' }).success, key).toBe(false);
      expect(itemUpdateSchema.safeParse({ [key]: 'x' }).success, key).toBe(false);
    }
  });
  it('accepts a null subcategory and requires at least one update field', () => {
    expect(itemCreateSchema.safeParse({ ...valid, subcategoryId: null }).success).toBe(true);
    expect(itemUpdateSchema.safeParse({}).success).toBe(false);
    expect(itemUpdateSchema.safeParse({ subcategoryId: null }).success).toBe(true);
  });
});

describe('item list query', () => {
  const q = (s: string): URLSearchParams => new URLSearchParams(s);
  it('applies defaults', () => {
    expect(parseItemListQuery(q(''))).toEqual({
      page: 1,
      limit: 20,
      status: 'active',
      sortBy: 'name',
      sortOrder: 'asc',
    });
  });
  it('accepts filters and status=all', () => {
    const parsed = parseItemListQuery(
      q(`status=all&itemType=product&categoryId=${CAT}&search=%20ab%20&sortBy=defaultPrice&sortOrder=desc`),
    );
    expect(parsed).toMatchObject({
      status: 'all',
      itemType: 'product',
      categoryId: CAT,
      search: 'ab',
      sortBy: 'defaultPrice',
      sortOrder: 'desc',
    });
  });
  it('rejects invalid known params with 400 and ignores unknown ones', () => {
    for (const bad of ['limit=0', 'limit=101', 'page=0', 'search=a', 'status=x', 'sortBy=id',
      'categoryId=zzz', 'itemType=x', 'sortOrder=up']) {
      expect(() => parseItemListQuery(q(bad)), bad).toThrowError();
    }
    expect(parseItemListQuery(q('foo=bar')).page).toBe(1);
    expect(itemListQuerySchema.safeParse({ search: '  ' }).success).toBe(true);
  });
});
