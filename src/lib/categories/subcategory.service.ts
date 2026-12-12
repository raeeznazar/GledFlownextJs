import { db } from '@/prisma/db';

import type { IAuditContext } from '../common/audit.service';
import { EntityStatus } from '../common/constants';
import { isForeignKeyViolation } from '../common/db-helpers';
import { ApiError } from '../common/errors';
import { invalidatingSummaries } from '../dashboard/summary-cache';

import { recordCategoryAudit } from './audit';
import { AuditEntityType, CategoryAuditAction, CategoryErrorCode } from './constants';
import {
  categoryInactive,
  categoryNotFound,
  mapUniqueViolation,
  subcategoryInUse,
  subcategoryNameTaken,
  subcategoryNotFound,
} from './errors';
import { invalidateCategoryLookups } from './lookup-cache';
import { toSubcategoryDto, type ISubcategoryDto } from './mapper';
import {
  countSubcategoryReferences,
  findSubcategoryNameConflict,
  lockCategory,
  lockSubcategory,
  nextSubcategorySortOrder,
} from './repository';
import type { TSubcategoryCreate, TSubcategoryUpdate } from './schemas';

async function mutate<TResult>(work: () => Promise<TResult>): Promise<TResult> {
  try {
    const result = await work();
    invalidateCategoryLookups();
    return result;
  } catch (error: unknown) {
    throw mapUniqueViolation(error);
  }
}

/** SUB-01 — Create under an active parent; categoryId always comes from the path. */
export async function createSubcategory(
  audit: IAuditContext,
  categoryId: string,
  input: TSubcategoryCreate,
): Promise<ISubcategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      // The parent lock serialises against a concurrent deactivation of the parent.
      const parent = await lockCategory(tx, categoryId);
      if (!parent) {
        throw categoryNotFound();
      }
      if (parent.status !== EntityStatus.Active) {
        throw categoryInactive();
      }
      if (await findSubcategoryNameConflict(tx, categoryId, input.name)) {
        throw subcategoryNameTaken();
      }
      const sortOrder = input.sortOrder ?? (await nextSubcategorySortOrder(tx, categoryId));
      const created = await tx.orm.public.Subcategory.create({
        categoryId,
        name: input.name,
        sortOrder,
        status: EntityStatus.Active,
        createdById: audit.actorId,
      });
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
        metadata: { categoryId, categoryName: parent.name },
      });
      return toSubcategoryDto(created);
    }),
  );
}

/** SUB-02 — Rename / reorder. The parent category can never change. */
async function updateSubcategoryCommitted(
  audit: IAuditContext,
  subcategoryId: string,
  input: TSubcategoryUpdate,
): Promise<ISubcategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockSubcategory(tx, subcategoryId);
      if (!current) {
        throw subcategoryNotFound();
      }
      const nameChanges = input.name !== undefined && input.name !== current.name;
      if (
        nameChanges &&
        (await findSubcategoryNameConflict(
          tx,
          current.categoryId,
          input.name as string,
          subcategoryId,
        ))
      ) {
        throw subcategoryNameTaken();
      }
      const patch: Record<string, unknown> = { updatedById: audit.actorId };
      if (input.name !== undefined) {
        patch['name'] = input.name;
      }
      if (input.sortOrder !== undefined) {
        patch['sortOrder'] = input.sortOrder;
      }
      const updated = await tx.orm.public.Subcategory.where({ id: subcategoryId }).update(
        patch as never,
      );
      if (!updated) {
        throw subcategoryNotFound();
      }
      if (nameChanges) {
        await recordCategoryAudit(tx, audit, {
          action: CategoryAuditAction.SubcategoryRenamed,
          entityType: AuditEntityType.Subcategory,
          entityId: updated.id,
          entityLabel: updated.name,
          changes: { name: { old: current.name, new: updated.name } },
          metadata: { categoryId: updated.categoryId },
        });
      }
      if (input.sortOrder !== undefined && input.sortOrder !== current.sortOrder) {
        await recordCategoryAudit(tx, audit, {
          action: CategoryAuditAction.SubcategoryReordered,
          entityType: AuditEntityType.Subcategory,
          entityId: updated.id,
          entityLabel: updated.name,
          changes: { sortOrder: { old: current.sortOrder, new: updated.sortOrder } },
          metadata: { categoryId: updated.categoryId },
        });
      }
      return toSubcategoryDto(updated);
    }),
  );
}

/** SUB-03 — Deactivate (never deletes; parent untouched). */
export async function deactivateSubcategory(
  audit: IAuditContext,
  subcategoryId: string,
): Promise<ISubcategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockSubcategory(tx, subcategoryId);
      if (!current) {
        throw subcategoryNotFound();
      }
      if (current.status === EntityStatus.Inactive) {
        throw new ApiError(
          409,
          CategoryErrorCode.SubcategoryAlreadyInactive,
          'The subcategory is already inactive.',
        );
      }
      const updated = await tx.orm.public.Subcategory.where({ id: subcategoryId }).update({
        status: EntityStatus.Inactive,
        updatedById: audit.actorId,
      });
      if (!updated) {
        throw subcategoryNotFound();
      }
      await recordCategoryAudit(tx, audit, {
        action: CategoryAuditAction.SubcategoryDeactivated,
        entityType: AuditEntityType.Subcategory,
        entityId: updated.id,
        entityLabel: updated.name,
        changes: { status: { old: current.status, new: updated.status } },
        metadata: { categoryId: updated.categoryId },
      });
      return toSubcategoryDto(updated);
    }),
  );
}

/** SUB-04 — Reactivate; requires an active parent and a still-free name. */
export async function reactivateSubcategory(
  audit: IAuditContext,
  subcategoryId: string,
): Promise<ISubcategoryDto> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockSubcategory(tx, subcategoryId);
      if (!current) {
        throw subcategoryNotFound();
      }
      if (current.status === EntityStatus.Active) {
        throw new ApiError(
          409,
          CategoryErrorCode.SubcategoryAlreadyActive,
          'The subcategory is already active.',
        );
      }
      const parent = await lockCategory(tx, current.categoryId);
      if (!parent || parent.status !== EntityStatus.Active) {
        throw categoryInactive();
      }
      if (await findSubcategoryNameConflict(tx, current.categoryId, current.name, subcategoryId)) {
        throw subcategoryNameTaken();
      }
      const updated = await tx.orm.public.Subcategory.where({ id: subcategoryId }).update({
        status: EntityStatus.Active,
        updatedById: audit.actorId,
      });
      if (!updated) {
        throw subcategoryNotFound();
      }
      await recordCategoryAudit(tx, audit, {
        action: CategoryAuditAction.SubcategoryReactivated,
        entityType: AuditEntityType.Subcategory,
        entityId: updated.id,
        entityLabel: updated.name,
        changes: { status: { old: current.status, new: updated.status } },
        metadata: { categoryId: updated.categoryId },
      });
      return toSubcategoryDto(updated);
    }),
  );
}

export const updateSubcategory = invalidatingSummaries(updateSubcategoryCommitted);

export interface IDeletedSubcategory {
  readonly id: string;
  readonly categoryId: string;
  readonly name: string;
}

/**
 * SUB-05 — Hard delete, only while no transaction or item references the subcategory.
 * Otherwise 409 SUBCATEGORY_IN_USE: deactivate it instead (history keeps its label).
 */
export async function deleteSubcategory(
  audit: IAuditContext,
  subcategoryId: string,
): Promise<IDeletedSubcategory> {
  return mutate(async () => {
    try {
      return await db.transaction(async tx => {
        const current = await lockSubcategory(tx, subcategoryId);
        if (!current) {
          throw subcategoryNotFound();
        }
        const references = await countSubcategoryReferences(tx, subcategoryId);
        if (references.transactionCount > 0 || references.itemCount > 0) {
          throw subcategoryInUse(references);
        }
        await tx.orm.public.Subcategory.where({ id: subcategoryId }).delete();
        await recordCategoryAudit(tx, audit, {
          action: CategoryAuditAction.SubcategoryDeleted,
          entityType: AuditEntityType.Subcategory,
          entityId: current.id,
          entityLabel: current.name,
          changes: { name: { old: current.name, new: null } },
          metadata: { categoryId: current.categoryId },
        });
        return { id: current.id, categoryId: current.categoryId, name: current.name };
      });
    } catch (error: unknown) {
      throw isForeignKeyViolation(error) ? subcategoryInUse() : error;
    }
  });
}
