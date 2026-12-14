import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findCategory: vi.fn(),
  findSubcategory: vi.fn(),
  nextCategorySort: vi.fn(),
  nextSubcategorySort: vi.fn(),
  categoryAudit: vi.fn(),
  customerAudit: vi.fn(),
  createCategory: vi.fn(),
  createSubcategory: vi.fn(),
  createCustomer: vi.fn(),
}));

vi.mock('../categories/repository', () => ({
  findCategoryNameConflict: mocks.findCategory,
  findSubcategoryNameConflict: mocks.findSubcategory,
  nextCategorySortOrder: mocks.nextCategorySort,
  nextSubcategorySortOrder: mocks.nextSubcategorySort,
}));
vi.mock('../categories/audit', () => ({ recordCategoryAudit: mocks.categoryAudit }));
vi.mock('../customers/audit', () => ({ recordCustomerAudit: mocks.customerAudit }));

import type { IAuditContext } from '../common/audit.service';
import type { TTx } from '../common/db-helpers';

import { createNewMasterData, type IMasterDataSnapshot } from './import-master-data';

const AUDIT: IAuditContext = {
  actorId: 'user-1',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const TX = {
  orm: {
    public: {
      Category: { create: mocks.createCategory },
      Subcategory: { create: mocks.createSubcategory },
      Customer: { create: mocks.createCustomer },
    },
  },
} as unknown as TTx; // Only the three create() calls are used; the rest is mocked at the module.

const SNAPSHOT: IMasterDataSnapshot = {
  categories: [{ id: 'cat-print', name: 'Printing', status: 'active' }],
  subcategories: [],
  customers: [],
};
const NOTHING = { categories: [], subcategories: [], customers: [] };

describe('createNewMasterData', () => {
  let counter = 0;
  beforeEach(() => {
    vi.clearAllMocks();
    counter = 0;
    mocks.findCategory.mockResolvedValue(null);
    mocks.findSubcategory.mockResolvedValue(null);
    mocks.nextCategorySort.mockResolvedValue(7);
    mocks.nextSubcategorySort.mockResolvedValue(3);
    mocks.createCategory.mockImplementation(async (row: Record<string, unknown>) => ({
      id: `cat-${(counter += 1)}`,
      ...row,
    }));
    mocks.createSubcategory.mockImplementation(async (row: Record<string, unknown>) => ({
      id: `sub-${(counter += 1)}`,
      ...row,
    }));
    mocks.createCustomer.mockImplementation(async (row: Record<string, unknown>) => ({
      id: `cus-${(counter += 1)}`,
      ...row,
    }));
  });

  it('creates new categories in file order, after the last sort order', async () => {
    const created = await createNewMasterData(
      TX,
      AUDIT,
      { ...NOTHING, categories: ['Travel', 'Rent'] },
      SNAPSHOT,
    );

    expect(created.categories.map(row => row.name)).toEqual(['Travel', 'Rent']);
    expect(mocks.createCategory.mock.calls.map(call => call[0].sortOrder)).toEqual([7, 8]);
    expect(mocks.createCategory).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active', createdById: 'user-1' }),
    );
  });

  it('audits every created record with the import as its source', async () => {
    await createNewMasterData(
      TX,
      AUDIT,
      {
        categories: ['Travel'],
        subcategories: [{ category: 'Travel', name: 'Fuel' }],
        customers: ['Ravi Kumar'],
      },
      SNAPSHOT,
    );

    expect(mocks.categoryAudit).toHaveBeenCalledTimes(2);
    expect(mocks.categoryAudit.mock.calls[0]?.[2]).toMatchObject({
      action: 'category.created',
      metadata: { source: 'transaction_import' },
    });
    expect(mocks.customerAudit).toHaveBeenCalledWith(
      TX,
      AUDIT,
      expect.objectContaining({ metadata: { source: 'transaction_import' } }),
    );
  });

  it('creates a subcategory under a category created in the same import', async () => {
    const created = await createNewMasterData(
      TX,
      AUDIT,
      { ...NOTHING, categories: ['Travel'], subcategories: [{ category: 'travel', name: 'Fuel' }] },
      SNAPSHOT,
    );

    expect(created.subcategories[0]).toMatchObject({ categoryId: 'cat-1', name: 'Fuel' });
    expect(mocks.createCategory.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.createSubcategory.mock.invocationCallOrder[0] as number,
    );
  });

  it('numbers subcategories under one parent consecutively', async () => {
    await createNewMasterData(
      TX,
      AUDIT,
      {
        ...NOTHING,
        subcategories: [
          { category: 'Printing', name: 'Posters' },
          { category: 'Printing', name: 'Banners' },
        ],
      },
      SNAPSHOT,
    );

    expect(mocks.createSubcategory.mock.calls.map(call => call[0].sortOrder)).toEqual([3, 4]);
    expect(mocks.nextSubcategorySort).toHaveBeenCalledOnce();
  });

  it('reuses a category another import created in the meantime', async () => {
    mocks.findCategory.mockResolvedValueOnce({ id: 'cat-won', name: 'Travel', status: 'active' });

    const created = await createNewMasterData(
      TX,
      AUDIT,
      { ...NOTHING, categories: ['Travel'] },
      SNAPSHOT,
    );

    expect(created.categories).toEqual([{ id: 'cat-won', name: 'Travel' }]);
    expect(mocks.createCategory).not.toHaveBeenCalled();
    expect(mocks.categoryAudit).not.toHaveBeenCalled();
  });

  it('answers 409 when the name belongs to an inactive category', async () => {
    mocks.findCategory.mockResolvedValueOnce({ id: 'cat-old', name: 'Travel', status: 'inactive' });

    await expect(
      createNewMasterData(TX, AUDIT, { ...NOTHING, categories: ['Travel'] }, SNAPSHOT),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('creates a customer with a name only', async () => {
    const created = await createNewMasterData(
      TX,
      AUDIT,
      { ...NOTHING, customers: ['Ravi Kumar'] },
      SNAPSHOT,
    );

    expect(created.customers).toEqual([{ id: 'cus-1', name: 'Ravi Kumar' }]);
    expect(mocks.createCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ phone: null, email: null, status: 'active' }),
    );
  });

  it('writes nothing when there is nothing to create', async () => {
    const created = await createNewMasterData(TX, AUDIT, NOTHING, SNAPSHOT);

    expect(created).toEqual(NOTHING);
    expect(mocks.nextCategorySort).not.toHaveBeenCalled();
  });
});
