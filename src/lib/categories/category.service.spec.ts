import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  lockCategory: vi.fn(),
  isCategoryReferenced: vi.fn(),
  findCategoryNameConflict: vi.fn(),
  listSubcategories: vi.fn(),
  nextCategorySortOrder: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  recordAudit: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock('@/prisma/db', () => {
  const tx = {
    orm: {
      public: {
        Category: { where: () => ({ update: h.update }), create: h.create },
      },
    },
  };
  return { db: { ...tx, transaction: (work: (t: unknown) => unknown) => work(tx) } };
});
vi.mock('./repository', () => ({
  findCategory: vi.fn(),
  findCategoryNameConflict: h.findCategoryNameConflict,
  getCategoryUsage: vi.fn(),
  isCategoryReferenced: h.isCategoryReferenced,
  listCategories: vi.fn(),
  listSubcategories: h.listSubcategories,
  listSubcategoriesFor: vi.fn(),
  lockCategory: h.lockCategory,
  nextCategorySortOrder: h.nextCategorySortOrder,
}));
vi.mock('./lookup-cache', () => ({ invalidateCategoryLookups: h.invalidate }));
vi.mock('./audit', () => ({ recordCategoryAudit: h.recordAudit }));

import {
  createCategory,
  deactivateCategory,
  reactivateCategory,
  updateCategory,
} from './category.service';

const audit = { actorId: 'u1', requestId: 'r', ip: null, platform: null, userAgent: null };
const category = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'c1',
  name: 'Sales',
  kind: 'income',
  sortOrder: 1,
  status: 'active',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.lockCategory.mockResolvedValue(category());
  h.findCategoryNameConflict.mockResolvedValue(null);
  h.isCategoryReferenced.mockResolvedValue(false);
  h.listSubcategories.mockResolvedValue([]);
  h.update.mockImplementation(() => Promise.resolve(category({ name: 'Renamed' })));
});

describe('category key rules', () => {
  it('create: duplicate name within the kind is 409 CATEGORY_NAME_TAKEN', async () => {
    h.findCategoryNameConflict.mockResolvedValue(category({ id: 'other' }));
    await expect(createCategory(audit, { name: 'Sales', kind: 'income' })).rejects.toMatchObject({
      status: 409,
      code: 'CATEGORY_NAME_TAKEN',
    });
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it('create: assigns the next sort order and invalidates lookups after commit', async () => {
    h.nextCategorySortOrder.mockResolvedValue(4);
    h.create.mockResolvedValue(category({ sortOrder: 4 }));
    await createCategory(audit, { name: 'New', kind: 'income' });
    expect(h.create.mock.calls[0]?.[0]).toMatchObject({ sortOrder: 4, status: 'active' });
    expect(h.invalidate).toHaveBeenCalledOnce();
  });

  it('update: changing kind of a referenced category is locked (409)', async () => {
    h.isCategoryReferenced.mockResolvedValue(true);
    await expect(updateCategory(audit, 'c1', { kind: 'expense' })).rejects.toMatchObject({
      code: 'CATEGORY_KIND_LOCKED',
    });
    expect(h.lockCategory).toHaveBeenCalledWith(expect.anything(), 'c1', true);
  });

  it('update: unchanged kind skips the reference check; rename checks the name', async () => {
    await updateCategory(audit, 'c1', { kind: 'income', sortOrder: 2 });
    expect(h.isCategoryReferenced).not.toHaveBeenCalled();
    expect(h.findCategoryNameConflict).not.toHaveBeenCalled();
    h.findCategoryNameConflict.mockResolvedValue(category({ id: 'other' }));
    await expect(updateCategory(audit, 'c1', { name: 'Other' })).rejects.toMatchObject({
      code: 'CATEGORY_NAME_TAKEN',
    });
  });

  it('update: kind change checks the name in the target kind and audits each change', async () => {
    h.update.mockResolvedValue(category({ kind: 'expense', name: 'Renamed' }));
    await updateCategory(audit, 'c1', { kind: 'expense', name: 'Renamed' });
    expect(h.findCategoryNameConflict).toHaveBeenCalledWith(
      expect.anything(),
      'expense',
      'Renamed',
      'c1',
    );
    expect(h.recordAudit.mock.calls.map(call => call[2].action)).toEqual([
      'category.renamed',
      'category.kind_changed',
    ]);
  });

  it('update: missing category is 404', async () => {
    h.lockCategory.mockResolvedValue(null);
    await expect(updateCategory(audit, 'c1', { name: 'x1' })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('deactivate/reactivate: already-in-state is 409; reactivate blocks on an active name clash', async () => {
    h.lockCategory.mockResolvedValue(category({ status: 'inactive' }));
    await expect(deactivateCategory(audit, 'c1')).rejects.toMatchObject({
      code: 'CATEGORY_ALREADY_INACTIVE',
    });
    h.findCategoryNameConflict.mockResolvedValue(category({ id: 'o', status: 'active' }));
    await expect(reactivateCategory(audit, 'c1')).rejects.toMatchObject({
      code: 'CATEGORY_NAME_TAKEN',
    });
    h.lockCategory.mockResolvedValue(category({ status: 'active' }));
    await expect(reactivateCategory(audit, 'c1')).rejects.toMatchObject({
      code: 'CATEGORY_ALREADY_ACTIVE',
    });
  });

  it('maps a lost unique-index race to the same 409', async () => {
    h.create.mockRejectedValue(
      Object.assign(new Error('duplicate key'), {
        code: '23505',
        constraint: 'categories_kind_name_lower_unique',
      }),
    );
    h.nextCategorySortOrder.mockResolvedValue(1);
    await expect(createCategory(audit, { name: 'Sales', kind: 'income' })).rejects.toMatchObject({
      code: 'CATEGORY_NAME_TAKEN',
    });
  });
});
