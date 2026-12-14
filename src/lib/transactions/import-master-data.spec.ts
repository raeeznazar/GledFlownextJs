import { describe, expect, it } from 'vitest';

import { ImportColumn, type IRawImportRow } from './import-columns';
import {
  describeNewSubcategory,
  extendLookups,
  planNewMasterData,
  type IMasterDataSnapshot,
} from './import-master-data';
import { subcategoryKey, type IImportLookups } from './import-rows';

const PRINTING = '0190aaaa-0000-7000-8000-000000000001';
const SNAPSHOT: IMasterDataSnapshot = {
  categories: [
    { id: PRINTING, name: 'Printing', status: 'active' },
    { id: 'cat-old', name: 'Legacy', status: 'inactive' },
  ],
  subcategories: [{ id: 'sub-1', categoryId: PRINTING, name: 'Flyers', status: 'active' }],
  customers: [{ name: 'Asha Menon' }],
};
const ALLOW = { categories: true, customers: true };
const DENY = { categories: false, customers: false };

const row = (
  rowNumber: number,
  category?: string,
  subcategory?: string,
  customer?: string,
): IRawImportRow => ({
  rowNumber,
  cells: {
    ...(customer === undefined ? {} : { [ImportColumn.Customer]: customer }),
    ...(category === undefined ? {} : { [ImportColumn.Category]: category }),
    ...(subcategory === undefined ? {} : { [ImportColumn.Subcategory]: subcategory }),
  },
});

describe('planNewMasterData', () => {
  it('plans a new category and a new subcategory under it, once, ignoring case', () => {
    const plan = planNewMasterData(
      [row(2, 'Travel', 'Fuel'), row(3, ' travel ', 'FUEL'), row(4, 'Travel', 'Taxi')],
      SNAPSHOT,
      ALLOW,
    );

    expect(plan.errors).toEqual([]);
    expect(plan.newData.categories).toEqual(['Travel']);
    expect(plan.newData.subcategories).toEqual([
      { category: 'Travel', name: 'Fuel' },
      { category: 'Travel', name: 'Taxi' },
    ]);
  });

  it('plans a new subcategory under an existing category', () => {
    const plan = planNewMasterData(
      [row(2, 'printing', 'Posters'), row(3, 'Printing', 'flyers')],
      SNAPSHOT,
      ALLOW,
    );

    expect(plan.newData.categories).toEqual([]);
    expect(plan.newData.subcategories).toEqual([{ category: 'Printing', name: 'Posters' }]);
  });

  it('never creates a name an inactive category already owns', () => {
    const plan = planNewMasterData([row(2, 'Legacy', 'Anything')], SNAPSHOT, ALLOW);

    expect(plan.newData).toEqual({ categories: [], subcategories: [], customers: [] });
    expect(plan.errors).toEqual([]);
  });

  it('reports a row error instead of creating when the user may not create categories', () => {
    const plan = planNewMasterData(
      [row(2, 'Travel', 'Fuel'), row(3, 'Printing', 'Posters')],
      SNAPSHOT,
      DENY,
    );

    expect(plan.newData).toEqual({ categories: [], subcategories: [], customers: [] });
    expect(plan.errors).toHaveLength(2);
    expect(plan.errors[0]).toMatchObject({
      row: 2,
      column: ImportColumn.Category,
    });
    expect(plan.errors[0]?.message).toContain('not allowed to create categories');
    expect(plan.errors[1]).toMatchObject({
      row: 3,
      column: ImportColumn.Subcategory,
    });
  });

  it('rejects names that are too short or too long', () => {
    const plan = planNewMasterData(
      [row(2, 'A'), row(3, 'Printing', 'x'.repeat(61))],
      SNAPSHOT,
      ALLOW,
    );

    expect(plan.newData).toEqual({ categories: [], subcategories: [], customers: [] });
    expect(plan.errors.map(error => [error.row, error.column])).toEqual([
      [2, ImportColumn.Category],
      [3, ImportColumn.Subcategory],
    ]);
  });

  it('leaves rows without a category to the row mapper', () => {
    const plan = planNewMasterData([row(2, undefined, 'Fuel')], SNAPSHOT, ALLOW);

    expect(plan.newData).toEqual({ categories: [], subcategories: [], customers: [] });
    expect(plan.errors).toEqual([]);
  });
});

describe('planNewMasterData customers', () => {
  it('plans an unknown customer name once, ignoring case', () => {
    const plan = planNewMasterData(
      [row(2, undefined, undefined, 'Ravi Kumar'), row(3, undefined, undefined, ' ravi kumar ')],
      SNAPSHOT,
      ALLOW,
    );

    expect(plan.newData.customers).toEqual(['Ravi Kumar']);
    expect(plan.errors).toEqual([]);
  });

  it('does not create a customer that exists, or one given as a phone number', () => {
    const plan = planNewMasterData(
      [row(2, undefined, undefined, 'asha menon'), row(3, undefined, undefined, '+919847012345')],
      SNAPSHOT,
      ALLOW,
    );

    expect(plan.newData.customers).toEqual([]);
    expect(plan.errors).toEqual([]);
  });

  it('reports a row error when the user may not create customers', () => {
    const plan = planNewMasterData([row(2, undefined, undefined, 'Ravi Kumar')], SNAPSHOT, {
      categories: true,
      customers: false,
    });

    expect(plan.newData.customers).toEqual([]);
    expect(plan.errors[0]).toMatchObject({ row: 2, column: ImportColumn.Customer });
  });

  it('rejects a name that is too short', () => {
    const plan = planNewMasterData([row(2, undefined, undefined, 'R')], SNAPSHOT, ALLOW);

    expect(plan.errors).toHaveLength(1);
  });
});

describe('extendLookups', () => {
  it('adds the created ids without touching the originals', () => {
    const base: IImportLookups = {
      categories: new Map(),
      subcategories: new Map(),
      items: new Map(),
      customers: new Map(),
      paymentMethods: new Map(),
    } as unknown as IImportLookups;

    const next = extendLookups(base, {
      categories: [{ id: 'c1', name: 'Travel' }],
      subcategories: [{ id: 's1', categoryId: 'c1', name: 'Fuel' }],
      customers: [{ id: 'u1', name: 'Ravi Kumar' }],
    });
    expect(next.customers.get('ravi kumar')).toEqual(['u1']);

    expect(next.categories.get('travel')).toBe('c1');
    expect(next.subcategories.get(subcategoryKey('c1', 'Fuel'))).toBe('s1');
    expect(base.categories.size).toBe(0);
  });
});

describe('describeNewSubcategory', () => {
  it('shows the parent and the name', () => {
    expect(describeNewSubcategory({ category: 'Travel', name: 'Fuel' })).toBe('Travel › Fuel');
  });
});
