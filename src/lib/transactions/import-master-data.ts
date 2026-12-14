import { recordCategoryAudit } from '../categories/audit';
import {
  AuditEntityType,
  CategoryAuditAction,
  MAX_NAME_LENGTH,
  MIN_NAME_LENGTH,
} from '../categories/constants';
import { categoryNameTaken, subcategoryNameTaken } from '../categories/errors';
import {
  findCategoryNameConflict,
  findSubcategoryNameConflict,
  nextCategorySortOrder,
  nextSubcategorySortOrder,
} from '../categories/repository';
import type { IAuditContext } from '../common/audit.service';
import { EntityStatus } from '../common/constants';
import type { TTx } from '../common/db-helpers';
import { ApiError, CommonErrorCode } from '../common/errors';
import { DetailCode } from '../common/validation';
import { recordCustomerAudit } from '../customers/audit';
import {
  CustomerAuditAction,
  MAX_NAME_LENGTH as MAX_CUSTOMER_NAME_LENGTH,
  MIN_NAME_LENGTH as MIN_CUSTOMER_NAME_LENGTH,
} from '../customers/constants';
import { normalizePhoneToE164 } from '../users/phone';

import { ImportColumn, type IImportRowError, type IRawImportRow } from './import-columns';
import { nameKey, subcategoryKey, type IImportLookups } from './import-rows';

/** Where a category, subcategory or customer a file introduced came from, for the audit trail. */
const IMPORT_SOURCE = 'transaction_import';
const NEW_PARENT_PREFIX = 'new:';

export interface IMasterCategory {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

export interface IMasterSubcategory {
  readonly id: string;
  readonly categoryId: string;
  readonly name: string;
  readonly status: string;
}

/** Every category and subcategory in every status: an inactive one still owns its name. */
export interface IMasterDataSnapshot {
  readonly categories: readonly IMasterCategory[];
  readonly subcategories: readonly IMasterSubcategory[];
  /** Only names are compared: customers are matched (and created) by name. */
  readonly customers: readonly { readonly name: string }[];
}

/** What the actor may create from a file. */
export interface IMasterDataPermissions {
  readonly categories: boolean;
  readonly customers: boolean;
}

export interface INewSubcategory {
  /** Display name of the parent: an existing category, or one of the new ones. */
  readonly category: string;
  readonly name: string;
}

export interface INewMasterData {
  readonly categories: readonly string[];
  readonly subcategories: readonly INewSubcategory[];
  /** Customers named in the sheet that no existing customer is called. */
  readonly customers: readonly string[];
}

export interface IMasterDataPlan {
  readonly newData: INewMasterData;
  readonly errors: readonly IImportRowError[];
}

export interface ICreatedMasterData {
  readonly categories: readonly { id: string; name: string }[];
  readonly subcategories: readonly {
    id: string;
    categoryId: string;
    name: string;
  }[];
  readonly customers: readonly { id: string; name: string }[];
}

const NOT_ALLOWED_MESSAGE = 'does not exist, and you are not allowed to create categories.';

function nameProblem(label: string, name: string): { code: string; message: string } | null {
  const length = name.trim().length;
  if (length < MIN_NAME_LENGTH) {
    return {
      code: DetailCode.TooShort,
      message: `${label} names need at least ${MIN_NAME_LENGTH} characters.`,
    };
  }
  if (length > MAX_NAME_LENGTH) {
    return {
      code: DetailCode.TooLong,
      message: `${label} names can have at most ${MAX_NAME_LENGTH} characters.`,
    };
  }
  return null;
}

const rowError = (
  row: number,
  column: IImportRowError['column'],
  code: string,
  message: string,
): IImportRowError => ({ row, column, code, message });

/**
 * A customer cell that is not a phone number and matches nobody by name becomes a new customer.
 * A phone number alone cannot create one (a customer needs a name), so it stays a row error from
 * the mapper. Names are not unique, so any existing customer with the name, active or not, wins.
 */
function planCustomer(
  row: IRawImportRow,
  known: ReadonlySet<string>,
  planned: Map<string, string>,
  canCreate: boolean,
  errors: IImportRowError[],
): void {
  const cell = row.cells[ImportColumn.Customer];
  if (cell === undefined || normalizePhoneToE164(cell) !== null) {
    return;
  }
  const key = nameKey(cell);
  if (known.has(key) || planned.has(key)) {
    return;
  }
  const name = cell.trim();
  const tooShort = name.length < MIN_CUSTOMER_NAME_LENGTH;
  const tooLong = name.length > MAX_CUSTOMER_NAME_LENGTH;
  if (!tooShort && !tooLong && canCreate) {
    planned.set(key, name);
    return;
  }
  const problem =
    tooShort || tooLong
      ? `Customer names need ${MIN_CUSTOMER_NAME_LENGTH} to ${MAX_CUSTOMER_NAME_LENGTH} characters.`
      : `Customer "${name}" does not exist, and you are not allowed to create customers.`;
  let code: string = DetailCode.NotFoundOrInactive;
  if (tooShort) {
    code = DetailCode.TooShort;
  } else if (tooLong) {
    code = DetailCode.TooLong;
  }
  errors.push(rowError(row.rowNumber, ImportColumn.Customer, code, problem));
}

/**
 * Works out which categories and subcategories the file mentions that do not exist yet. Pure:
 * it reads the snapshot and the rows and writes nothing.
 *
 * - A name that matches an existing one in ANY status is never created (the unique index
 *   covers inactive rows too); an inactive match is reported by the row mapper.
 * - Creating needs `canCreate` (the category:create permission); without it a missing name is
 *   a row error instead.
 * - A subcategory is created under its category, which may itself be new.
 */
export function planNewMasterData(
  rows: readonly IRawImportRow[],
  snapshot: IMasterDataSnapshot,
  allowed: IMasterDataPermissions,
): IMasterDataPlan {
  const canCreate = allowed.categories;
  const categoryByKey = new Map(snapshot.categories.map(row => [nameKey(row.name), row]));
  const existingSubcategories = new Set(
    snapshot.subcategories.map(row => subcategoryKey(row.categoryId, row.name)),
  );
  const newCategories = new Map<string, string>();
  const newSubcategories = new Map<string, INewSubcategory>();
  const knownCustomers = new Set(snapshot.customers.map(row => nameKey(row.name)));
  const newCustomers = new Map<string, string>();
  const errors: IImportRowError[] = [];

  for (const row of rows) {
    planCustomer(row, knownCustomers, newCustomers, allowed.customers, errors);
    const categoryCell = row.cells[ImportColumn.Category];
    if (categoryCell === undefined) {
      continue;
    }
    const categoryKey = nameKey(categoryCell);
    const existing = categoryByKey.get(categoryKey);
    if (!existing && !newCategories.has(categoryKey)) {
      const problem = nameProblem('Category', categoryCell);
      if (problem) {
        errors.push(rowError(row.rowNumber, ImportColumn.Category, problem.code, problem.message));
        continue;
      }
      if (!canCreate) {
        errors.push(
          rowError(
            row.rowNumber,
            ImportColumn.Category,
            DetailCode.NotFoundOrInactive,
            `Category "${categoryCell.trim()}" ${NOT_ALLOWED_MESSAGE}`,
          ),
        );
        continue;
      }
      newCategories.set(categoryKey, categoryCell.trim());
    }
    if (existing && existing.status !== EntityStatus.Active) {
      continue;
    }

    const subcategoryCell = row.cells[ImportColumn.Subcategory];
    if (subcategoryCell === undefined) {
      continue;
    }
    const parentKey = existing ? existing.id : `${NEW_PARENT_PREFIX}${categoryKey}`;
    const composite = subcategoryKey(parentKey, subcategoryCell);
    if (existingSubcategories.has(composite) || newSubcategories.has(composite)) {
      continue;
    }
    const problem = nameProblem('Subcategory', subcategoryCell);
    if (problem) {
      errors.push(rowError(row.rowNumber, ImportColumn.Subcategory, problem.code, problem.message));
    } else if (!canCreate) {
      errors.push(
        rowError(
          row.rowNumber,
          ImportColumn.Subcategory,
          DetailCode.NotFoundOrInactive,
          `Subcategory "${subcategoryCell.trim()}" ${NOT_ALLOWED_MESSAGE}`,
        ),
      );
    } else {
      newSubcategories.set(composite, {
        category: existing?.name ?? newCategories.get(categoryKey) ?? categoryCell.trim(),
        name: subcategoryCell.trim(),
      });
    }
  }
  return {
    newData: {
      categories: [...newCategories.values()],
      subcategories: [...newSubcategories.values()],
      customers: [...newCustomers.values()],
    },
    errors,
  };
}

/**
 * Creates the planned categories and subcategories inside the import transaction, with the same
 * name check, sort order and audit entry the category module uses. They commit or roll back with
 * the transactions that need them. A name taken in the meantime (a lost race) is the category
 * module's own 409.
 */
export async function createNewMasterData(
  tx: TTx,
  audit: IAuditContext,
  newData: INewMasterData,
  snapshot: IMasterDataSnapshot,
): Promise<ICreatedMasterData> {
  const orm = tx.orm.public;
  const categories: { id: string; name: string }[] = [];
  const subcategories: { id: string; categoryId: string; name: string }[] = [];

  let nextSort = newData.categories.length > 0 ? await nextCategorySortOrder(tx) : 0;
  for (const name of newData.categories) {
    // Sequential on purpose: one transaction connection, and the sort order follows file order.
    const taken = await findCategoryNameConflict(tx, name);
    if (taken) {
      // Created by someone else since the snapshot: reuse it, unless it is inactive.
      if (taken.status !== EntityStatus.Active) {
        throw categoryNameTaken();
      }
      categories.push({ id: taken.id, name: taken.name });
      continue;
    }
    const created = await orm.Category.create({
      name,
      sortOrder: nextSort,
      status: EntityStatus.Active,
      createdById: audit.actorId,
    });
    nextSort += 1;
    categories.push({ id: created.id, name: created.name });
    await recordCategoryAudit(tx, audit, {
      action: CategoryAuditAction.CategoryCreated,
      entityType: AuditEntityType.Category,
      entityId: created.id,
      entityLabel: created.name,
      changes: {
        name: { old: null, new: created.name },
        sortOrder: { old: null, new: created.sortOrder },
        status: { old: null, new: created.status },
      },
      metadata: { source: IMPORT_SOURCE },
    });
  }

  const parentIdByKey = new Map<string, string>([
    ...snapshot.categories.map((row): [string, string] => [nameKey(row.name), row.id]),
    ...categories.map((row): [string, string] => [nameKey(row.name), row.id]),
  ]);
  const nextSortByParent = new Map<string, number>();
  for (const sub of newData.subcategories) {
    const categoryId = parentIdByKey.get(nameKey(sub.category));
    if (categoryId === undefined) {
      throw new ApiError(
        500,
        CommonErrorCode.InternalError,
        `Parent category "${sub.category}" was not found while creating.`,
      );
    }
    // Sequential on purpose: one transaction connection, and sort orders follow file order.
    const takenSub = await findSubcategoryNameConflict(tx, categoryId, sub.name);
    if (takenSub) {
      if (takenSub.status !== EntityStatus.Active) {
        throw subcategoryNameTaken();
      }
      subcategories.push({ id: takenSub.id, categoryId, name: takenSub.name });
      continue;
    }
    const sortOrder =
      nextSortByParent.get(categoryId) ?? (await nextSubcategorySortOrder(tx, categoryId));
    nextSortByParent.set(categoryId, sortOrder + 1);
    const created = await orm.Subcategory.create({
      categoryId,
      name: sub.name,
      sortOrder,
      status: EntityStatus.Active,
      createdById: audit.actorId,
    });
    subcategories.push({ id: created.id, categoryId, name: created.name });
    await recordCategoryAudit(tx, audit, {
      action: CategoryAuditAction.SubcategoryCreated,
      entityType: AuditEntityType.Subcategory,
      entityId: created.id,
      entityLabel: created.name,
      changes: {
        name: { old: null, new: created.name },
        sortOrder: { old: null, new: created.sortOrder },
        status: { old: null, new: created.status },
      },
      metadata: {
        categoryId,
        categoryName: sub.category,
        source: IMPORT_SOURCE,
      },
    });
  }

  const customers: { id: string; name: string }[] = [];
  for (const name of newData.customers) {
    // Sequential on purpose: one transaction connection, and the audit order follows file order.
    const created = await orm.Customer.create({
      name,
      phone: null,
      email: null,
      company: null,
      notes: null,
      status: EntityStatus.Active,
      createdById: audit.actorId,
    });
    customers.push({ id: created.id, name: created.name });
    await recordCustomerAudit(tx, audit, {
      action: CustomerAuditAction.Created,
      entityId: created.id,
      entityLabel: created.name,
      changes: { name: { old: null, new: created.name } },
      metadata: { source: IMPORT_SOURCE },
    });
  }
  return { categories, subcategories, customers };
}

/** The lookups with what was just created added, so the rows resolve to the new ids. */
export function extendLookups(
  lookups: IImportLookups,
  created: ICreatedMasterData,
): IImportLookups {
  const categories = new Map(lookups.categories);
  const subcategories = new Map(lookups.subcategories);
  for (const row of created.categories) {
    categories.set(nameKey(row.name), row.id);
  }
  for (const row of created.subcategories) {
    subcategories.set(subcategoryKey(row.categoryId, row.name), row.id);
  }
  const customers = new Map(lookups.customers);
  for (const row of created.customers) {
    const key = nameKey(row.name);
    customers.set(key, [...(customers.get(key) ?? []), row.id]);
  }
  return { ...lookups, categories, subcategories, customers };
}

/** `Category › Subcategory`, as shown in the preview. */
export const describeNewSubcategory = (sub: INewSubcategory): string =>
  `${sub.category} › ${sub.name}`;
