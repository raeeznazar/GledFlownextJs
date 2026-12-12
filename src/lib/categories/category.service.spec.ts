import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  lockCategory: vi.fn(),
  findCategoryNameConflict: vi.fn(),
  listSubcategories: vi.fn(),
  nextCategorySortOrder: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  countRefs: vi.fn(),
  deleteSubs: vi.fn(),
  create: vi.fn(),
  createSub: vi.fn(),
  recordAudit: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock('@/prisma/db', () => {
  const tx = {
    orm: {
      public: {
        Category: { where: () => ({ update: h.update, delete: h.remove }), create: h.create },
        Subcategory: { create: h.createSub },
      },
    },
  };
  return { db: { ...tx, transaction: (work: (t: unknown) => unknown) => work(tx) } };
});
vi.mock('./repository', () => ({
  findCategory: vi.fn(),
  findCategoryNameConflict: h.findCategoryNameConflict,
  getCategoryUsage: vi.fn(),
  countCategoryReferences: h.countRefs,
  countReferencesBySubcategory: vi.fn(),
  deleteSubcategoriesOf: h.deleteSubs,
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
  deleteCategory,
  reactivateCategory,
  updateCategory,
} from './category.service';

const audit = { actorId: 'u1', requestId: 'r', ip: null, platform: null, userAgent: null };
const category = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'c1',
  name: 'Sales',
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
  h.listSubcategories.mockResolvedValue([]);
  h.countRefs.mockResolvedValue({ transactionCount: 0, itemCount: 0 });
  h.update.mockImplementation(() => Promise.resolve(category({ name: 'Renamed' })));
});

describe('category key rules', () => {
  it('create: duplicate name is 409 CATEGORY_NAME_TAKEN', async () => {
    h.findCategoryNameConflict.mockResolvedValue(category({ id: 'other' }));
    await expect(createCategory(audit, { name: 'Sales', subcategories: [] })).rejects.toMatchObject({
      status: 409,
      code: 'CATEGORY_NAME_TAKEN',
    });
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it('create: assigns the next sort order and invalidates lookups after commit', async () => {
    h.nextCategorySortOrder.mockResolvedValue(4);
    h.create.mockResolvedValue(category({ sortOrder: 4 }));
    await createCategory(audit, { name: 'New', subcategories: [] });
    expect(h.create.mock.calls[0]?.[0]).toMatchObject({ sortOrder: 4, status: 'active' });
    expect(h.invalidate).toHaveBeenCalledOnce();
  });

  it('create: creates the subcategories under the new category in the given order', async () => {
    h.nextCategorySortOrder.mockResolvedValue(1);
    h.create.mockResolvedValue(category({ name: 'Printing' }));
    h.createSub.mockImplementation((row: { name: string; sortOrder: number }) =>
      Promise.resolve({ id: `s-${row.sortOrder}`, categoryId: 'c1', status: 'active', ...row,
        createdAt: new Date(), updatedAt: new Date() }),
    );
    const created = await createCategory(audit, {
      name: 'Printing',
      subcategories: ['Colour print', 'B&W print'],
    });
    expect(h.createSub.mock.calls.map(call => call[0])).toEqual([
      expect.objectContaining({ categoryId: 'c1', name: 'Colour print', sortOrder: 1 }),
      expect.objectContaining({ categoryId: 'c1', name: 'B&W print', sortOrder: 2 }),
    ]);
    expect(created.subcategories?.map(sub => sub.name)).toEqual(['Colour print', 'B&W print']);
    expect(h.recordAudit.mock.calls.map(call => call[2].action)).toEqual([
      'category.created',
      'subcategory.created',
      'subcategory.created',
    ]);
  });

  it('create: a taken name creates no subcategory', async () => {
    h.findCategoryNameConflict.mockResolvedValue(category({ id: 'other' }));
    await expect(
      createCategory(audit, { name: 'Sales', subcategories: ['Colour print'] }),
    ).rejects.toMatchObject({ code: 'CATEGORY_NAME_TAKEN' });
    expect(h.createSub).not.toHaveBeenCalled();
  });

  it('update: a sort-order change skips the name check; a rename checks the name', async () => {
    await updateCategory(audit, 'c1', { sortOrder: 2 });
    expect(h.findCategoryNameConflict).not.toHaveBeenCalled();
    h.findCategoryNameConflict.mockResolvedValue(category({ id: 'other' }));
    await expect(updateCategory(audit, 'c1', { name: 'Other' })).rejects.toMatchObject({
      code: 'CATEGORY_NAME_TAKEN',
    });
  });

  it('update: audits a rename and a reorder separately', async () => {
    h.update.mockResolvedValue(category({ name: 'Renamed', sortOrder: 5 }));
    await updateCategory(audit, 'c1', { name: 'Renamed', sortOrder: 5 });
    expect(h.findCategoryNameConflict).toHaveBeenCalledWith(expect.anything(), 'Renamed', 'c1');
    expect(h.recordAudit.mock.calls.map(call => call[2].action)).toEqual([
      'category.renamed',
      'category.reordered',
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
        constraint: 'categories_name_lower_unique',
      }),
    );
    h.nextCategorySortOrder.mockResolvedValue(1);
    await expect(createCategory(audit, { name: 'Sales', subcategories: [] })).rejects.toMatchObject({
      code: 'CATEGORY_NAME_TAKEN',
    });
  });
});

describe('deleteCategory', () => {
  it('deletes an unreferenced category with its subcategories and audits it', async () => {
    h.listSubcategories.mockResolvedValue([{ id: 's1', name: 'Colour print' }]);
    const result = await deleteCategory(audit, 'c1');
    expect(result).toEqual({ id: 'c1', name: 'Sales', deletedSubcategoryCount: 1 });
    expect(h.deleteSubs).toHaveBeenCalledWith(expect.anything(), 'c1');
    expect(h.remove).toHaveBeenCalledOnce();
    expect(h.recordAudit.mock.calls[0]?.[2]).toMatchObject({
      action: 'category.deleted',
      metadata: { deletedSubcategories: ['Colour print'] },
    });
    expect(h.invalidate).toHaveBeenCalledOnce();
  });

  it.each([
    ['transactions', { transactionCount: 2, itemCount: 0 }],
    ['items', { transactionCount: 0, itemCount: 3 }],
  ])('refuses with 409 CATEGORY_IN_USE when %s reference it', async (_name, counts) => {
    h.countRefs.mockResolvedValue(counts);
    await expect(deleteCategory(audit, 'c1')).rejects.toMatchObject({
      status: 409,
      code: 'CATEGORY_IN_USE',
    });
    expect(h.deleteSubs).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it('is 404 for a missing category', async () => {
    h.lockCategory.mockResolvedValue(null);
    await expect(deleteCategory(audit, 'c1')).rejects.toMatchObject({ status: 404 });
  });

  it('maps a foreign-key refusal after the check to the same 409', async () => {
    h.remove.mockRejectedValue(
      Object.assign(new Error('violates foreign key constraint'), { code: '23503' }),
    );
    await expect(deleteCategory(audit, 'c1')).rejects.toMatchObject({ code: 'CATEGORY_IN_USE' });
  });
});
