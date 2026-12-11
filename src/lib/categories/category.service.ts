import { db } from '@/prisma/db';

import type { IAuditContext } from '../common/audit.service';
import { EntityStatus } from '../common/constants';
import { ApiError } from '../common/errors';
import { invalidatingSummaries } from '../dashboard/summary-cache';

import { recordCategoryAudit } from './audit';
import {
  AuditEntityType,
  CategoryAuditAction,
  CategoryErrorCode,
  MAX_CATEGORIES_LISTED,
} from './constants';
import {
  categoryKindLocked,
  categoryNameTaken,
  categoryNotFound,
  mapUniqueViolation,
} from './errors';
import { invalidateCategoryLookups } from './lookup-cache';
import {
  toCategoryDto,
  toNestedSubcategory,
  type ICategoryDetailDto,
  type ICategoryDto,
} from './mapper';
import {
  findCategory,
  findCategoryNameConflict,
  getCategoryUsage,
  isCategoryReferenced,
  listCategories,
  listSubcategories,
  listSubcategoriesFor,
  lockCategory,
  nextCategorySortOrder,
} from './repository';
import type { TCategoryCreate, TCategoryListQuery, TCategoryUpdate } from './schemas';

type TCategoryRow = NonNullable<Awaited<ReturnType<typeof findCategory>>>;

const NESTED = 'subcategories';

async function loadWithSubcategories(
  host: Parameters<typeof findCategory>[0],
  row: TCategoryRow,
): Promise<ICategoryDto> {
  return toCategoryDto(row, await listSubcategories(host, row.id));
}

/**
 * Runs a mutation and maps a unique-index violation (lost race past the pre-check) to the
 * documented 409. The lookup cache is invalidated only after the transaction committed.
 */
async function mutate<TResult>(work: () => Promise<TResult>): Promise<TResult> {
  try {
    const result = await work();
    invalidateCategoryLookups();
    return result;
  } catch (error: unknown) {
    throw mapUniqueViolation(error);
  }
}

/** CAT-01 — Management list (nested, includes inactive; not paginated, hard cap 500). */
export async function listCategoryTree(query: TCategoryListQuery): Promise<ICategoryDto[]> {
  const rows = await listCategories(db, query);
  if (rows.length > MAX_CATEGORIES_LISTED) {
    throw new ApiError(
      422,
      CategoryErrorCode.CategoryLimitExceeded,
      `More than ${MAX_CATEGORIES_LISTED} categories match; ` +
        'narrow the list with kind, status or search.',
    );
  }
  const withNesting = query.include.split(',').some(part => part.trim() === NESTED);
  if (!withNesting) {
    return rows.map(row => toCategoryDto(row));
  }
  const subcategories = await listSubcategoriesFor(
    db,
    rows.map(row => row.id),
    query,
  );
  const needle = query.search?.toLowerCase();
  return rows.map(row => {
    const own = subcategories.filter(sub => sub.categoryId === row.id);
    // A category whose own name matches keeps all its subcategories; otherwise only the
    // matching ones are shown beneath the parent that the match pulled in.
    const shown =
      needle && !row.name.toLowerCase().includes(needle)
        ? own.filter(sub => sub.name.toLowerCase().includes(needle))
        : own;
    return toCategoryDto(row, shown);
  });
}

/** CAT-02 — Create. */
export async function createCategory(
  audit: IAuditContext,
  input: TCategoryCreate,
): Promise<ICategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      if (await findCategoryNameConflict(tx, input.kind, input.name)) {
        throw categoryNameTaken();
      }
      const sortOrder = input.sortOrder ?? (await nextCategorySortOrder(tx, input.kind));
      const created = await tx.orm.public.Category.create({
        name: input.name,
        kind: input.kind,
        sortOrder,
        status: EntityStatus.Active,
        createdById: audit.actorId,
      });
      await recordCategoryAudit(tx, audit, {
        action: CategoryAuditAction.CategoryCreated,
        entityType: AuditEntityType.Category,
        entityId: created.id,
        entityLabel: created.name,
        changes: {
          name: { old: null, new: created.name },
          kind: { old: null, new: created.kind },
          sortOrder: { old: null, new: created.sortOrder },
          status: { old: null, new: created.status },
        },
      });
      return toCategoryDto(created, []);
    }),
  );
}

/** CAT-03 — Detail with usage counts. */
export async function getCategoryDetail(categoryId: string): Promise<ICategoryDetailDto> {
  const row = await findCategory(db, categoryId);
  if (!row) {
    throw categoryNotFound();
  }
  const [subcategories, usage] = await Promise.all([
    listSubcategories(db, categoryId),
    getCategoryUsage(db, categoryId),
  ]);
  return {
    ...toCategoryDto(row, subcategories),
    // Parent status is reported separately: an active subcategory under an inactive
    // category is not selectable (see activeSubcategoryCount definition).
    subcategories: subcategories.map(toNestedSubcategory),
    usage: {
      transactionCount: usage.transactionCount,
      itemCount: usage.itemCount,
      activeSubcategoryCount: usage.activeSubcategoryCount,
      lastUsedAt: usage.lastUsedAt ? usage.lastUsedAt.toISOString() : null,
    },
  };
}

/** CAT-04 — Rename / reorder / change kind (only while unreferenced). */
async function updateCategoryCommitted(
  audit: IAuditContext,
  categoryId: string,
  input: TCategoryUpdate,
): Promise<ICategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockCategory(tx, categoryId, input.kind !== undefined);
      if (!current) {
        throw categoryNotFound();
      }
      const kindChanges = input.kind !== undefined && input.kind !== current.kind;
      const nameChanges = input.name !== undefined && input.name !== current.name;
      const targetKind = input.kind ?? current.kind;
      const targetName = input.name ?? current.name;

      if (kindChanges && (await isCategoryReferenced(tx, categoryId))) {
        throw categoryKindLocked();
      }
      if (
        (kindChanges || nameChanges) &&
        (await findCategoryNameConflict(tx, targetKind, targetName, categoryId))
      ) {
        throw categoryNameTaken();
      }

      const patch: Record<string, unknown> = { updatedById: audit.actorId };
      if (input.name !== undefined) {
        patch['name'] = input.name;
      }
      if (input.kind !== undefined) {
        patch['kind'] = input.kind;
      }
      if (input.sortOrder !== undefined) {
        patch['sortOrder'] = input.sortOrder;
      }
      const updated = await tx.orm.public.Category.where({ id: categoryId }).update(patch as never);
      if (!updated) {
        throw categoryNotFound();
      }

      const events: Array<[string, string, unknown, unknown]> = [];
      if (nameChanges) {
        events.push([CategoryAuditAction.CategoryRenamed, 'name', current.name, updated.name]);
      }
      if (kindChanges) {
        events.push([CategoryAuditAction.CategoryKindChanged, 'kind', current.kind, updated.kind]);
      }
      if (input.sortOrder !== undefined && input.sortOrder !== current.sortOrder) {
        events.push([
          CategoryAuditAction.CategoryReordered,
          'sortOrder',
          current.sortOrder,
          updated.sortOrder,
        ]);
      }
      for (const [action, field, before, after] of events) {
        await recordCategoryAudit(tx, audit, {
          action,
          entityType: AuditEntityType.Category,
          entityId: updated.id,
          entityLabel: updated.name,
          changes: { [field]: { old: before, new: after } },
        });
      }
      return loadWithSubcategories(tx, updated);
    }),
  );
}

/** CAT-05 — Deactivate (never deletes; subcategory statuses untouched). */
export async function deactivateCategory(
  audit: IAuditContext,
  categoryId: string,
): Promise<ICategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockCategory(tx, categoryId);
      if (!current) {
        throw categoryNotFound();
      }
      if (current.status === EntityStatus.Inactive) {
        throw new ApiError(
          409,
          CategoryErrorCode.CategoryAlreadyInactive,
          'The category is already inactive.',
        );
      }
      const updated = await tx.orm.public.Category.where({ id: categoryId }).update({
        status: EntityStatus.Inactive,
        updatedById: audit.actorId,
      });
      if (!updated) {
        throw categoryNotFound();
      }
      await recordCategoryAudit(tx, audit, {
        action: CategoryAuditAction.CategoryDeactivated,
        entityType: AuditEntityType.Category,
        entityId: updated.id,
        entityLabel: updated.name,
        changes: { status: { old: current.status, new: updated.status } },
      });
      return loadWithSubcategories(tx, updated);
    }),
  );
}

/** CAT-06 — Reactivate (fails if the name was reused by another category meanwhile). */
export async function reactivateCategory(
  audit: IAuditContext,
  categoryId: string,
): Promise<ICategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockCategory(tx, categoryId);
      if (!current) {
        throw categoryNotFound();
      }
      if (current.status === EntityStatus.Active) {
        throw new ApiError(
          409,
          CategoryErrorCode.CategoryAlreadyActive,
          'The category is already active.',
        );
      }
      const conflict = await findCategoryNameConflict(tx, current.kind, current.name, categoryId);
      if (conflict && conflict.status === EntityStatus.Active) {
        throw categoryNameTaken();
      }
      const updated = await tx.orm.public.Category.where({ id: categoryId }).update({
        status: EntityStatus.Active,
        updatedById: audit.actorId,
      });
      if (!updated) {
        throw categoryNotFound();
      }
      await recordCategoryAudit(tx, audit, {
        action: CategoryAuditAction.CategoryReactivated,
        entityType: AuditEntityType.Category,
        entityId: updated.id,
        entityLabel: updated.name,
        changes: { status: { old: current.status, new: updated.status } },
      });
      return loadWithSubcategories(tx, updated);
    }),
  );
}

export const updateCategory = invalidatingSummaries(updateCategoryCommitted);
