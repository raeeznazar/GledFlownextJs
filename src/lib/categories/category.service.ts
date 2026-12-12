import { db } from "@/prisma/db";

import type { IAuditContext } from "../common/audit.service";
import { EntityStatus } from "../common/constants";
import { isForeignKeyViolation } from "../common/db-helpers";
import { ApiError } from "../common/errors";
import { invalidatingSummaries } from "../dashboard/summary-cache";

import { recordCategoryAudit } from "./audit";
import {
  AuditEntityType,
  CategoryAuditAction,
  CategoryErrorCode,
  MAX_CATEGORIES_LISTED,
  SORT_ORDER_STEP,
} from "./constants";
import {
  categoryInUse,
  categoryNameTaken,
  categoryNotFound,
  mapUniqueViolation,
} from "./errors";
import { invalidateCategoryLookups } from "./lookup-cache";
import {
  toCategoryDto,
  type ICategoryDetailDto,
  toNestedSubcategory,
  type ICategoryDto,
} from "./mapper";
import {
  countCategoryReferences,
  countReferencesBySubcategory,
  deleteSubcategoriesOf,
  findCategory,
  findCategoryNameConflict,
  getCategoryUsage,
  listCategories,
  listSubcategories,
  listSubcategoriesFor,
  lockCategory,
  nextCategorySortOrder,
} from "./repository";
import type {
  TCategoryCreate,
  TCategoryListQuery,
  TCategoryUpdate,
} from "./schemas";

type TCategoryRow = NonNullable<Awaited<ReturnType<typeof findCategory>>>;

const NESTED = "subcategories";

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
export async function listCategoryTree(
  query: TCategoryListQuery,
): Promise<ICategoryDto[]> {
  const rows = await listCategories(db, query);
  if (rows.length > MAX_CATEGORIES_LISTED) {
    throw new ApiError(
      422,
      CategoryErrorCode.CategoryLimitExceeded,
      `More than ${MAX_CATEGORIES_LISTED} categories match; ` +
        "narrow the list with status or search.",
    );
  }
  const withNesting = query.include
    .split(",")
    .some((part) => part.trim() === NESTED);
  if (!withNesting) {
    return rows.map((row) => toCategoryDto(row));
  }
  const subcategories = await listSubcategoriesFor(
    db,
    rows.map((row) => row.id),
    query,
  );
  const needle = query.search?.toLowerCase();
  return rows.map((row) => {
    const own = subcategories.filter((sub) => sub.categoryId === row.id);
    // A category whose own name matches keeps all its subcategories; otherwise only the
    // matching ones are shown beneath the parent that the match pulled in.
    const shown =
      needle && !row.name.toLowerCase().includes(needle)
        ? own.filter((sub) => sub.name.toLowerCase().includes(needle))
        : own;
    return toCategoryDto(row, shown);
  });
}

/** CAT-02 — Create the category together with its initial subcategories, atomically. */
export async function createCategory(
  audit: IAuditContext,
  input: TCategoryCreate,
): Promise<ICategoryDto> {
  return mutate(() =>
    db.transaction(async (tx) => {
      if (await findCategoryNameConflict(tx, input.name)) {
        throw categoryNameTaken();
      }
      const sortOrder = input.sortOrder ?? (await nextCategorySortOrder(tx));
      const created = await tx.orm.public.Category.create({
        name: input.name,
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
          sortOrder: { old: null, new: created.sortOrder },
          status: { old: null, new: created.status },
        },
      });
      // Sequential on purpose: one transaction connection runs statements one at a time, and
      // a loop keeps the create and audit rows in the order the caller listed the names.
      const subcategories = [];
      for (const [index, name] of input.subcategories.entries()) {
        const subcategory = await tx.orm.public.Subcategory.create({
          categoryId: created.id,
          name,
          sortOrder: (index + 1) * SORT_ORDER_STEP,
          status: EntityStatus.Active,
          createdById: audit.actorId,
        });
        await recordCategoryAudit(tx, audit, {
          action: CategoryAuditAction.SubcategoryCreated,
          entityType: AuditEntityType.Subcategory,
          entityId: subcategory.id,
          entityLabel: subcategory.name,
          changes: {
            name: { old: null, new: subcategory.name },
            sortOrder: { old: null, new: subcategory.sortOrder },
            status: { old: null, new: subcategory.status },
          },
          metadata: { categoryId: created.id },
        });
        subcategories.push(subcategory);
      }
      return toCategoryDto(created, subcategories);
    }),
  );
}

/** CAT-03 — Detail with usage counts, and which subcategories could be removed. */
export async function getCategoryDetail(
  categoryId: string,
): Promise<ICategoryDetailDto> {
  const row = await findCategory(db, categoryId);
  if (!row) {
    throw categoryNotFound();
  }
  const [subcategories, usage, categoryRefs] = await Promise.all([
    listSubcategories(db, categoryId),
    getCategoryUsage(db, categoryId),
    countCategoryReferences(db, categoryId),
  ]);
  const subRefs = await countReferencesBySubcategory(
    db,
    subcategories.map((sub) => sub.id),
  );
  return {
    ...toCategoryDto(row, subcategories),
    subcategories: subcategories.map((sub) => {
      const refs = subRefs.get(sub.id) ?? { transactionCount: 0, itemCount: 0 };
      return {
        ...toNestedSubcategory(sub),
        ...refs,
        removable: refs.transactionCount === 0 && refs.itemCount === 0,
      };
    }),
    usage: {
      transactionCount: usage.transactionCount,
      itemCount: usage.itemCount,
      activeSubcategoryCount: usage.activeSubcategoryCount,
      lastUsedAt: usage.lastUsedAt ? usage.lastUsedAt.toISOString() : null,
      removable:
        categoryRefs.transactionCount === 0 && categoryRefs.itemCount === 0,
    },
  };
}

/** CAT-04 — Rename / reorder. */
async function updateCategoryCommitted(
  audit: IAuditContext,
  categoryId: string,
  input: TCategoryUpdate,
): Promise<ICategoryDto> {
  return mutate(() =>
    db.transaction(async (tx) => {
      const current = await lockCategory(tx, categoryId);
      if (!current) {
        throw categoryNotFound();
      }
      const nameChanges =
        input.name !== undefined && input.name !== current.name;

      if (
        nameChanges &&
        input.name !== undefined &&
        (await findCategoryNameConflict(tx, input.name, categoryId))
      ) {
        throw categoryNameTaken();
      }

      const patch: Record<string, unknown> = { updatedById: audit.actorId };
      if (input.name !== undefined) {
        patch["name"] = input.name;
      }
      if (input.sortOrder !== undefined) {
        patch["sortOrder"] = input.sortOrder;
      }
      const updated = await tx.orm.public.Category.where({
        id: categoryId,
      }).update(patch as never);
      if (!updated) {
        throw categoryNotFound();
      }

      const events: Array<[string, string, unknown, unknown]> = [];
      if (nameChanges) {
        events.push([
          CategoryAuditAction.CategoryRenamed,
          "name",
          current.name,
          updated.name,
        ]);
      }
      if (
        input.sortOrder !== undefined &&
        input.sortOrder !== current.sortOrder
      ) {
        events.push([
          CategoryAuditAction.CategoryReordered,
          "sortOrder",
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
    db.transaction(async (tx) => {
      const current = await lockCategory(tx, categoryId);
      if (!current) {
        throw categoryNotFound();
      }
      if (current.status === EntityStatus.Inactive) {
        throw new ApiError(
          409,
          CategoryErrorCode.CategoryAlreadyInactive,
          "The category is already inactive.",
        );
      }
      const updated = await tx.orm.public.Category.where({
        id: categoryId,
      }).update({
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
    db.transaction(async (tx) => {
      const current = await lockCategory(tx, categoryId);
      if (!current) {
        throw categoryNotFound();
      }
      if (current.status === EntityStatus.Active) {
        throw new ApiError(
          409,
          CategoryErrorCode.CategoryAlreadyActive,
          "The category is already active.",
        );
      }
      const conflict = await findCategoryNameConflict(
        tx,
        current.name,
        categoryId,
      );
      if (conflict && conflict.status === EntityStatus.Active) {
        throw categoryNameTaken();
      }
      const updated = await tx.orm.public.Category.where({
        id: categoryId,
      }).update({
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

export interface IDeletedCategory {
  readonly id: string;
  readonly name: string;
  readonly deletedSubcategoryCount: number;
}

/**
 * CAT-07 — Hard delete, only while no transaction or item references the category. Its
 * subcategories go with it (they hold no references either, as every referencing row also
 * carries the category). Otherwise 409 CATEGORY_IN_USE: deactivate it instead.
 */
export async function deleteCategory(
  audit: IAuditContext,
  categoryId: string,
): Promise<IDeletedCategory> {
  return mutate(async () => {
    try {
      return await db.transaction(async (tx) => {
        const current = await lockCategory(tx, categoryId);
        if (!current) {
          throw categoryNotFound();
        }
        const references = await countCategoryReferences(tx, categoryId);
        if (references.transactionCount > 0 || references.itemCount > 0) {
          throw categoryInUse(references);
        }
        const subcategories = await listSubcategories(tx, categoryId);
        await deleteSubcategoriesOf(tx, categoryId);
        await tx.orm.public.Category.where({ id: categoryId }).delete();
        await recordCategoryAudit(tx, audit, {
          action: CategoryAuditAction.CategoryDeleted,
          entityType: AuditEntityType.Category,
          entityId: current.id,
          entityLabel: current.name,
          changes: { name: { old: current.name, new: null } },
          metadata: {
            deletedSubcategories: subcategories.map((sub) => sub.name),
          },
        });
        return {
          id: current.id,
          name: current.name,
          deletedSubcategoryCount: subcategories.length,
        };
      });
    } catch (error: unknown) {
      // A reference created after the check (FK RESTRICT) is the same conflict.
      throw isForeignKeyViolation(error) ? categoryInUse() : error;
    }
  });
}
