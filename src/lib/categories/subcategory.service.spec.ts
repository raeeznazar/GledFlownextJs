import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  lockCategory: vi.fn(),
  lockSubcategory: vi.fn(),
  findSubcategoryNameConflict: vi.fn(),
  nextSubcategorySortOrder: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  countRefs: vi.fn(),
  create: vi.fn(),
  recordAudit: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock('@/prisma/db', () => {
  const tx = {
    orm: {
      public: {
        Subcategory: { where: () => ({ update: h.update, delete: h.remove }), create: h.create },
      },
    },
  };
  return { db: { ...tx, transaction: (work: (t: unknown) => unknown) => work(tx) } };
});
vi.mock('./repository', () => ({
  findSubcategoryNameConflict: h.findSubcategoryNameConflict,
  countSubcategoryReferences: h.countRefs,
  lockCategory: h.lockCategory,
  lockSubcategory: h.lockSubcategory,
  nextSubcategorySortOrder: h.nextSubcategorySortOrder,
}));
vi.mock('./lookup-cache', () => ({ invalidateCategoryLookups: h.invalidate }));
vi.mock('./audit', () => ({ recordCategoryAudit: h.recordAudit }));

import {
  createSubcategory,
  deactivateSubcategory,
  deleteSubcategory,
  reactivateSubcategory,
  updateSubcategory,
} from './subcategory.service';

const audit = { actorId: 'u1', requestId: 'r', ip: null, platform: null, userAgent: null };
const sub = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 's1',
  categoryId: 'c1',
  name: 'Posters',
  sortOrder: 1,
  status: 'active',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.lockCategory.mockResolvedValue({ id: 'c1', name: 'Sales', status: 'active' });
  h.lockSubcategory.mockResolvedValue(sub());
  h.findSubcategoryNameConflict.mockResolvedValue(null);
  h.update.mockResolvedValue(sub({ name: 'Renamed' }));
  h.countRefs.mockResolvedValue({ transactionCount: 0, itemCount: 0 });
});

describe('subcategory key rules', () => {
  it('create: parent must exist (404) and be active (409)', async () => {
    h.lockCategory.mockResolvedValueOnce(null);
    await expect(createSubcategory(audit, 'c1', { name: 'Ab' })).rejects.toMatchObject({
      status: 404,
    });
    h.lockCategory.mockResolvedValueOnce({ id: 'c1', status: 'inactive' });
    await expect(createSubcategory(audit, 'c1', { name: 'Ab' })).rejects.toMatchObject({
      status: 409,
      code: 'CATEGORY_INACTIVE',
    });
  });

  it('create: duplicate name under the parent is 409; success invalidates lookups', async () => {
    h.findSubcategoryNameConflict.mockResolvedValueOnce(sub({ id: 'x' }));
    await expect(createSubcategory(audit, 'c1', { name: 'Posters' })).rejects.toMatchObject({
      code: 'SUBCATEGORY_NAME_TAKEN',
    });
    h.nextSubcategorySortOrder.mockResolvedValue(3);
    h.create.mockResolvedValue(sub({ sortOrder: 3 }));
    await createSubcategory(audit, 'c1', { name: 'Posters' });
    expect(h.create.mock.calls[0]?.[0]).toMatchObject({ categoryId: 'c1', sortOrder: 3 });
    expect(h.invalidate).toHaveBeenCalledOnce();
  });

  it('update: name checked in the same parent only when it changes; parent never patched', async () => {
    await updateSubcategory(audit, 's1', { sortOrder: 5 });
    expect(h.findSubcategoryNameConflict).not.toHaveBeenCalled();
    await updateSubcategory(audit, 's1', { name: 'Renamed' });
    expect(h.findSubcategoryNameConflict).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      'Renamed',
      's1',
    );
    expect(h.update.mock.calls[1]?.[0]).not.toHaveProperty('categoryId');
    h.findSubcategoryNameConflict.mockResolvedValue(sub({ id: 'x' }));
    await expect(updateSubcategory(audit, 's1', { name: 'Taken' })).rejects.toMatchObject({
      code: 'SUBCATEGORY_NAME_TAKEN',
    });
  });

  it('deactivate/reactivate: state guards, inactive parent and name clash', async () => {
    h.lockSubcategory.mockResolvedValue(sub({ status: 'inactive' }));
    await expect(deactivateSubcategory(audit, 's1')).rejects.toMatchObject({
      code: 'SUBCATEGORY_ALREADY_INACTIVE',
    });
    h.lockCategory.mockResolvedValueOnce({ id: 'c1', status: 'inactive' });
    await expect(reactivateSubcategory(audit, 's1')).rejects.toMatchObject({
      code: 'CATEGORY_INACTIVE',
    });
    h.findSubcategoryNameConflict.mockResolvedValueOnce(sub({ id: 'x' }));
    await expect(reactivateSubcategory(audit, 's1')).rejects.toMatchObject({
      code: 'SUBCATEGORY_NAME_TAKEN',
    });
    h.lockSubcategory.mockResolvedValue(sub({ status: 'active' }));
    await expect(reactivateSubcategory(audit, 's1')).rejects.toMatchObject({
      code: 'SUBCATEGORY_ALREADY_ACTIVE',
    });
  });
});

describe('deleteSubcategory', () => {
  it('deletes an unreferenced subcategory and audits it', async () => {
    await expect(deleteSubcategory(audit, 's1')).resolves.toEqual({
      id: 's1',
      categoryId: 'c1',
      name: 'Posters',
    });
    expect(h.remove).toHaveBeenCalledOnce();
    expect(h.recordAudit.mock.calls[0]?.[2]).toMatchObject({ action: 'subcategory.deleted' });
    expect(h.invalidate).toHaveBeenCalledOnce();
  });

  it.each([
    ['transactions', { transactionCount: 1, itemCount: 0 }],
    ['items', { transactionCount: 0, itemCount: 1 }],
  ])('refuses with 409 SUBCATEGORY_IN_USE when %s reference it', async (_name, counts) => {
    h.countRefs.mockResolvedValue(counts);
    await expect(deleteSubcategory(audit, 's1')).rejects.toMatchObject({
      status: 409,
      code: 'SUBCATEGORY_IN_USE',
    });
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('is 404 for a missing subcategory', async () => {
    h.lockSubcategory.mockResolvedValue(null);
    await expect(deleteSubcategory(audit, 's1')).rejects.toMatchObject({ status: 404 });
  });

  it('maps a foreign-key refusal after the check to the same 409', async () => {
    h.remove.mockRejectedValue(
      Object.assign(new Error('violates foreign key constraint'), { code: '23503' }),
    );
    await expect(deleteSubcategory(audit, 's1')).rejects.toMatchObject({
      code: 'SUBCATEGORY_IN_USE',
    });
  });
});
