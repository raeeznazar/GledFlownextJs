import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  update: vi.fn(),
  remove: vi.fn(),
  countItemTransactions: vi.fn(),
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
    orm: { public: { Item: { where: () => ({ update: h.update, delete: h.remove }) } } },
  };
  return { db: { ...tx, transaction: (work: (t: unknown) => unknown) => work(tx) } };
});
vi.mock('./repository', () => ({
  lockItem: h.lockItem,
  countItemTransactions: h.countItemTransactions,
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

import { deleteItem, listItems, updateItem } from './item.service';
import { computeItemActions } from './mapper';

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
    h.findCategoryForUpdate.mockResolvedValue({ id: CAT, status: 'inactive' });
    await expect(updateItem(audit, 'i1', { categoryId: CAT, defaultPrice: '12.00' })).resolves
      .toBeDefined();
    expect(h.findCategoryForUpdate).not.toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledOnce();
  });

  it('validates the new category when it changes (inactive -> 409)', async () => {
    h.findCategoryForUpdate.mockResolvedValue({ id: CAT2, status: 'inactive' });
    await expect(updateItem(audit, 'i1', { categoryId: CAT2 })).rejects.toMatchObject({
      status: 409,
    });
  });

  it('rejects a changed category that does not exist (404)', async () => {
    h.findCategoryForUpdate.mockResolvedValueOnce(null);
    await expect(updateItem(audit, 'i1', { categoryId: CAT2 })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('refuses to move category while keeping the old subcategory', async () => {
    h.lockItem.mockResolvedValue(item({ subcategoryId: SUB }));
    h.findCategoryForUpdate.mockResolvedValue({ id: CAT2, status: 'active' });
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

describe('deleteItem', () => {
  it('deletes an unused item and audits it', async () => {
    h.countItemTransactions.mockResolvedValue(0);
    await expect(deleteItem(audit, 'i1')).resolves.toEqual({ id: 'i1', name: 'Print' });
    expect(h.remove).toHaveBeenCalledOnce();
    expect(h.recordAudit.mock.calls[0]?.[2]).toMatchObject({ action: 'item.deleted' });
  });

  it('refuses an item that transactions use, and keeps it', async () => {
    h.countItemTransactions.mockResolvedValue(2);
    await expect(deleteItem(audit, 'i1')).rejects.toMatchObject({ status: 409, code: 'ITEM_IN_USE' });
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('maps a foreign-key refusal after the check to the same conflict', async () => {
    h.countItemTransactions.mockResolvedValue(0);
    h.remove.mockRejectedValue(new Error('violates foreign key constraint 23503'));
    await expect(deleteItem(audit, 'i1')).rejects.toMatchObject({ code: 'ITEM_IN_USE' });
  });

  it('404s for an unknown item', async () => {
    h.lockItem.mockResolvedValue(null);
    await expect(deleteItem(audit, 'nope')).rejects.toMatchObject({ status: 404 });
  });
});

describe('computeItemActions', () => {
  const ALL = ['item:view', 'item:edit', 'item:deactivate', 'item:delete'];

  it('follows the caller permissions and the item status', () => {
    expect(computeItemActions('active', ALL)).toEqual(['edit', 'deactivate', 'delete']);
    expect(computeItemActions('inactive', ALL)).toEqual(['reactivate', 'delete']);
    expect(computeItemActions('active', ['item:view', 'item:edit'])).toEqual(['edit']);
    expect(computeItemActions('active', ['item:view'])).toEqual([]);
  });
});
