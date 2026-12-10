import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  update: vi.fn(),
  lockItem: vi.fn(),
  findItemDetail: vi.fn(),
  findItemNameConflict: vi.fn(),
  findCategoryForUpdate: vi.fn(),
  findSubcategoryForUpdate: vi.fn(),
  listItemsPage: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('@/prisma/db', () => {
  const tx = {
    orm: { public: { Item: { where: () => ({ update: h.update }) } } },
  };
  return { db: { ...tx, transaction: (work: (t: unknown) => unknown) => work(tx) } };
});
vi.mock('./repository', () => ({
  lockItem: h.lockItem,
  findItemDetail: h.findItemDetail,
  findItemNameConflict: h.findItemNameConflict,
  findCategoryForUpdate: h.findCategoryForUpdate,
  findSubcategoryForUpdate: h.findSubcategoryForUpdate,
  listItemsPage: h.listItemsPage,
}));
vi.mock('../common/audit.service', async importOriginal => ({
  ...(await importOriginal<typeof import('../common/audit.service')>()),
  recordAudit: h.recordAudit,
}));

import { listItems, updateItem } from './item.service';

const audit = { actorId: 'u1', requestId: 'r', ip: null, platform: null, userAgent: null };
const CAT = '11111111-1111-4111-8111-111111111111';
const CAT2 = '22222222-2222-4222-8222-222222222222';
const SUB = '33333333-3333-4333-8333-333333333333';

const item = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'i1',
  name: 'Print',
  itemType: 'service',
  categoryId: CAT,
  subcategoryId: null,
  defaultPrice: '10.00',
  status: 'active',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  category: { id: CAT, name: 'Sales' },
  subcategory: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.lockItem.mockResolvedValue(item());
  h.findItemDetail.mockResolvedValue(item());
  h.findItemNameConflict.mockResolvedValue(null);
  h.update.mockResolvedValue(undefined);
});

describe('updateItem category revalidation', () => {
  it('does not fail when the unchanged category was deactivated later', async () => {
    h.findCategoryForUpdate.mockResolvedValue({ id: CAT, status: 'inactive', kind: 'income' });
    await expect(updateItem(audit, 'i1', { categoryId: CAT, defaultPrice: '12.00' })).resolves
      .toBeDefined();
    expect(h.findCategoryForUpdate).not.toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledOnce();
  });

  it('validates the new category when it changes (inactive -> 409)', async () => {
    h.findCategoryForUpdate.mockResolvedValue({ id: CAT2, status: 'inactive', kind: 'income' });
    await expect(updateItem(audit, 'i1', { categoryId: CAT2 })).rejects.toMatchObject({
      status: 409,
    });
  });

  it('rejects a changed category of the wrong kind (422) and a missing one (404)', async () => {
    h.findCategoryForUpdate.mockResolvedValueOnce({ id: CAT2, status: 'active', kind: 'expense' });
    await expect(updateItem(audit, 'i1', { categoryId: CAT2 })).rejects.toMatchObject({
      status: 422,
    });
    h.findCategoryForUpdate.mockResolvedValueOnce(null);
    await expect(updateItem(audit, 'i1', { categoryId: CAT2 })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('refuses to move category while keeping the old subcategory', async () => {
    h.lockItem.mockResolvedValue(item({ subcategoryId: SUB }));
    h.findCategoryForUpdate.mockResolvedValue({ id: CAT2, status: 'active', kind: 'income' });
    await expect(updateItem(audit, 'i1', { categoryId: CAT2 })).rejects.toMatchObject({
      code: 'SUBCATEGORY_CATEGORY_MISMATCH',
    });
  });

  it('rejects edits of an inactive item and skips the write when nothing changed', async () => {
    h.lockItem.mockResolvedValueOnce(item({ status: 'inactive' }));
    await expect(updateItem(audit, 'i1', { name: 'X1' })).rejects.toMatchObject({
      code: 'ITEM_INACTIVE',
    });
    await updateItem(audit, 'i1', { categoryId: CAT, defaultPrice: '10' });
    expect(h.update).not.toHaveBeenCalled();
    expect(h.recordAudit).not.toHaveBeenCalled();
  });

  it('checks the name only when it changes case-insensitively', async () => {
    await updateItem(audit, 'i1', { name: 'PRINT' });
    expect(h.findItemNameConflict).not.toHaveBeenCalled();
    h.findItemNameConflict.mockResolvedValue({ id: 'other' });
    await expect(updateItem(audit, 'i1', { name: 'Other' })).rejects.toMatchObject({
      code: 'ITEM_NAME_TAKEN',
    });
  });
});

describe('listItems meta', () => {
  it('uses the shared paginate meta with appliedFilters and no top-level status', async () => {
    h.listItemsPage.mockResolvedValue({ rows: [item()], total: 45 });
    const { items, meta } = await listItems({
      page: 2,
      limit: 20,
      status: 'all',
      sortBy: 'name',
      sortOrder: 'asc',
      itemType: 'service',
      search: 'pri',
    });
    expect(items).toHaveLength(1);
    expect(meta).toEqual({
      page: 2,
      limit: 20,
      total: 45,
      totalPages: 3,
      hasNextPage: true,
      sortBy: 'name',
      sortOrder: 'asc',
      appliedFilters: {
        status: 'all',
        itemType: 'service',
        categoryId: null,
        subcategoryId: null,
        search: 'pri',
      },
    });
    expect(meta).not.toHaveProperty('status');
  });
});
