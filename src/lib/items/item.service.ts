import { db } from '@/prisma/db';

import { categoryInactive, categoryNotFound, subcategoryNotFound } from '../categories/errors';
import type { TCategoryRow, TSubcategoryRow } from '../categories/repository';
import type { IAuditContext, IFieldChange } from '../common/audit.service';
import { diffFields, recordAudit } from '../common/audit.service';
import { EntityStatus } from '../common/constants';
import type { TOrmHost } from '../common/db-helpers';
import { ApiError } from '../common/errors';
import { paginate, type IPageMeta } from '../common/pagination';
import { invalidatingSummaries } from '../dashboard/summary-cache';
import { formatMoney } from '../transactions/money';

import { isForeignKeyViolation } from '../common/db-helpers';
import { ITEM_AUDIT_ENTITY, ItemAuditAction, ItemErrorCode } from './constants';
import {
  itemInactive,
  itemInUse,
  itemNameTaken,
  itemNotFound,
  mapItemUniqueViolation,
  subcategoryCategoryMismatch,
  subcategoryInactive,
} from './errors';
import { toItemDto, type IItemDto } from './mapper';
import {
  findCategoryForUpdate,
  findItemDetail,
  findItemNameConflict,
  countItemTransactions,
  findSubcategoryForUpdate,
  listItemsPage,
  lockItem,
} from './repository';
import type { TItemCreate, TItemListQuery, TItemUpdate } from './schemas';

async function mutate<TResult>(work: () => Promise<TResult>): Promise<TResult> {
  try {
    return await work();
  } catch (error: unknown) {
    throw mapItemUniqueViolation(error);
  }
}

async function recordItemAudit(
  host: TOrmHost,
  audit: IAuditContext,
  entry: {
    action: string;
    itemId: string;
    label: string;
    changes: Record<string, IFieldChange>;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await recordAudit(host, audit, {
    action: entry.action,
    entityType: ITEM_AUDIT_ENTITY,
    entityId: entry.itemId,
    entityLabel: entry.label,
    changes: entry.changes,
    metadata: entry.metadata ?? null,
  });
}

/** Locks the category and checks: exists (404), active (409). */
async function requireActiveCategory(host: TOrmHost, categoryId: string): Promise<TCategoryRow> {
  const category = await findCategoryForUpdate(host, categoryId);
  if (!category) {
    throw categoryNotFound();
  }
  if (category.status !== EntityStatus.Active) {
    throw categoryInactive();
  }
  return category;
}

/** Locks the subcategory and checks: exists (404), under the category (422), active (409). */
async function requireSubcategoryOf(
  host: TOrmHost,
  subcategoryId: string,
  categoryId: string,
): Promise<TSubcategoryRow> {
  const subcategory = await findSubcategoryForUpdate(host, subcategoryId);
  if (!subcategory) {
    throw subcategoryNotFound();
  }
  if (subcategory.categoryId !== categoryId) {
    throw subcategoryCategoryMismatch();
  }
  if (subcategory.status !== EntityStatus.Active) {
    throw subcategoryInactive();
  }
  return subcategory;
}

async function loadDto(host: TOrmHost, id: string): Promise<IItemDto> {
  const row = await findItemDetail(host, id);
  if (!row) {
    throw itemNotFound();
  }
  return toItemDto(row);
}

const snapshot = (row: {
  name: string;
  itemType: string;
  categoryId: string;
  subcategoryId: string | null;
  defaultPrice: string;
  status: string;
}): Record<string, unknown> => ({
  name: row.name,
  itemType: row.itemType,
  categoryId: row.categoryId,
  subcategoryId: row.subcategoryId,
  defaultPrice: formatMoney(row.defaultPrice),
  status: row.status,
});

// ---- ITM-01 ---------------------------------------------------------------------------------

export function listItems(
  query: TItemListQuery,
): Promise<{ items: IItemDto[]; meta: IPageMeta }> {
  return paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      appliedFilters: {
        status: query.status,
        itemType: query.itemType ?? null,
        categoryId: query.categoryId ?? null,
        subcategoryId: query.subcategoryId ?? null,
        search: query.search ?? null,
      },
    },
    async () => {
      const { rows, total } = await listItemsPage(db, query);
      return { items: rows.map(toItemDto), total };
    },
  );
}

// ---- ITM-03 ---------------------------------------------------------------------------------

export const getItem = (id: string): Promise<IItemDto> => loadDto(db, id);

// ---- ITM-02 ---------------------------------------------------------------------------------

export function createItem(audit: IAuditContext, input: TItemCreate): Promise<IItemDto> {
  return mutate(() =>
    db.transaction(async tx => {
      if (await findItemNameConflict(tx, input.name)) {
        throw itemNameTaken();
      }
      const category = await requireActiveCategory(tx, input.categoryId);
      const subcategoryId = input.subcategoryId ?? null;
      if (subcategoryId) {
        await requireSubcategoryOf(tx, subcategoryId, category.id);
      }
      const created = await tx.orm.public.Item.create({
        name: input.name,
        itemType: input.itemType,
        categoryId: category.id,
        subcategoryId,
        defaultPrice: formatMoney(input.defaultPrice),
        status: EntityStatus.Active,
        createdById: audit.actorId,
      });
      await recordItemAudit(tx, audit, {
        action: ItemAuditAction.Created,
        itemId: created.id,
        label: created.name,
        changes: diffFields({}, snapshot(created)),
      });
      return loadDto(tx, created.id);
    }),
  );
}

// ---- ITM-04 ---------------------------------------------------------------------------------

function updateItemCommitted(
  audit: IAuditContext,
  itemId: string,
  input: TItemUpdate,
): Promise<IItemDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockItem(tx, itemId);
      if (!current) {
        throw itemNotFound();
      }
      // Implementation choice (spec silent): an inactive item must be reactivated before editing.
      if (current.status !== EntityStatus.Active) {
        throw itemInactive();
      }

      if (input.name !== undefined && input.name.toLowerCase() !== current.name.toLowerCase()) {
        if (await findItemNameConflict(tx, input.name, itemId)) {
          throw itemNameTaken();
        }
      }

      const categoryId = input.categoryId ?? current.categoryId;
      const categoryChanges = categoryId !== current.categoryId;
      // Revalidated only when it actually changes: an unchanged category that was deactivated
      // later must not block edits of other fields.
      if (categoryChanges) {
        await requireActiveCategory(tx, categoryId);
      }

      let subcategoryId = current.subcategoryId;
      if (input.subcategoryId !== undefined) {
        subcategoryId = input.subcategoryId;
        const changed = subcategoryId !== current.subcategoryId;
        // Re-checked when it or the category changed (the pair must stay consistent).
        if (subcategoryId && (changed || categoryChanges)) {
          await requireSubcategoryOf(tx, subcategoryId, categoryId);
        }
      } else if (categoryChanges && current.subcategoryId) {
        // Moving category while keeping the old subcategory would create an unrelated pair.
        throw subcategoryCategoryMismatch();
      }

      const next = {
        name: input.name ?? current.name,
        itemType: input.itemType ?? current.itemType,
        categoryId,
        subcategoryId,
        defaultPrice:
          input.defaultPrice !== undefined ? formatMoney(input.defaultPrice) : current.defaultPrice,
        status: current.status,
      };
      const changes = diffFields(snapshot(current), snapshot(next));
      if (Object.keys(changes).length === 0) {
        return loadDto(tx, itemId);
      }
      // Transactions keep their own price/name snapshots, so none of them is touched here.
      await tx.orm.public.Item.where({ id: itemId }).update({
        name: next.name,
        itemType: next.itemType,
        categoryId: next.categoryId,
        subcategoryId: next.subcategoryId,
        defaultPrice: next.defaultPrice,
        updatedById: audit.actorId,
      });
      await recordItemAudit(tx, audit, {
        action: ItemAuditAction.Updated,
        itemId,
        label: next.name,
        changes,
      });
      return loadDto(tx, itemId);
    }),
  );
}

// ---- ITM-05 / ITM-06 ------------------------------------------------------------------------

export function deactivateItem(audit: IAuditContext, itemId: string): Promise<IItemDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockItem(tx, itemId);
      if (!current) {
        throw itemNotFound();
      }
      if (current.status === EntityStatus.Inactive) {
        throw new ApiError(409, ItemErrorCode.ItemAlreadyInactive, 'The item is already inactive.');
      }
      await tx.orm.public.Item.where({ id: itemId }).update({
        status: EntityStatus.Inactive,
        updatedById: audit.actorId,
      });
      await recordItemAudit(tx, audit, {
        action: ItemAuditAction.Deactivated,
        itemId,
        label: current.name,
        changes: { status: { old: current.status, new: EntityStatus.Inactive } },
      });
      return loadDto(tx, itemId);
    }),
  );
}

export function reactivateItem(audit: IAuditContext, itemId: string): Promise<IItemDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockItem(tx, itemId);
      if (!current) {
        throw itemNotFound();
      }
      if (current.status === EntityStatus.Active) {
        throw new ApiError(409, ItemErrorCode.ItemAlreadyActive, 'The item is already active.');
      }
      await requireActiveCategory(tx, current.categoryId);
      if (current.subcategoryId) {
        await requireSubcategoryOf(tx, current.subcategoryId, current.categoryId);
      }
      if (await findItemNameConflict(tx, current.name, itemId)) {
        throw itemNameTaken();
      }
      await tx.orm.public.Item.where({ id: itemId }).update({
        status: EntityStatus.Active,
        updatedById: audit.actorId,
      });
      await recordItemAudit(tx, audit, {
        action: ItemAuditAction.Reactivated,
        itemId,
        label: current.name,
        changes: { status: { old: current.status, new: EntityStatus.Active } },
      });
      return loadDto(tx, itemId);
    }),
  );
}

// ---- ITM-07 ---------------------------------------------------------------------------------

/** Permanent delete: only an item no transaction references; otherwise 409 (deactivate instead). */
export async function deleteItem(
  audit: IAuditContext,
  itemId: string,
): Promise<{ id: string; name: string }> {
  try {
    return await db.transaction(async tx => {
      const current = await lockItem(tx, itemId);
      if (!current) {
        throw itemNotFound();
      }
      if ((await countItemTransactions(tx, itemId)) > 0) {
        throw itemInUse();
      }
      await tx.orm.public.Item.where({ id: itemId }).delete();
      await recordItemAudit(tx, audit, {
        action: ItemAuditAction.Deleted,
        itemId,
        label: current.name,
        changes: { name: { old: current.name, new: null } },
      });
      return { id: current.id, name: current.name };
    });
  } catch (error: unknown) {
    // A transaction recorded after the check (FK RESTRICT) is the same conflict.
    throw isForeignKeyViolation(error) ? itemInUse() : error;
  }
}

export const updateItem = invalidatingSummaries(updateItemCommitted);
