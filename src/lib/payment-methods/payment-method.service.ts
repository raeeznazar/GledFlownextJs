import { db } from '@/prisma/db';

import { recordAudit, type IAuditContext } from '../common/audit.service';
import { EntityStatus } from '../common/constants';
import { paginate, type IPageMeta } from '../common/pagination';
import { invalidatingSummaries } from '../dashboard/summary-cache';

import {
  PAYMENT_METHOD_AUDIT_ENTITY,
  PaymentMethodAuditAction,
} from './constants';
import {
  alreadyActive,
  alreadyInactive,
  duplicateCode,
  duplicateName,
  mapUniqueViolation,
  paymentMethodNotFound,
} from './errors';
import { toPaymentMethodDto, type IPaymentMethodDto } from './mapper';
import {
  countUsage,
  findCodeConflict,
  findNameConflict,
  listPaymentMethodsPage,
  lockPaymentMethod,
} from './repository';
import type {
  TPaymentMethodCreate,
  TPaymentMethodListQuery,
  TPaymentMethodUpdate,
} from './schemas';

/** Runs a mutation and maps a lost unique-index race (past the pre-check) to the documented 409. */
async function mutate<TResult>(work: () => Promise<TResult>): Promise<TResult> {
  try {
    return await work();
  } catch (error: unknown) {
    throw mapUniqueViolation(error);
  }
}

async function usageOf(id: string): Promise<number> {
  return (await countUsage(db, [id])).get(id) ?? 0;
}

/** PAY-01 — management list: active and inactive, with usage counts, paginated in SQL. */
export function listPaymentMethods(
  query: TPaymentMethodListQuery,
): Promise<{ items: IPaymentMethodDto[]; meta: IPageMeta }> {
  return paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      appliedFilters: { status: query.status, search: query.search ?? null },
    },
    async window => {
      const { rows, total } = await listPaymentMethodsPage(db, query, window);
      const usage = await countUsage(
        db,
        rows.map(row => row.id),
      );
      return { items: rows.map(row => toPaymentMethodDto(row, usage.get(row.id) ?? 0)), total };
    },
  );
}

/** PAY-02 — create (always active; the code is fixed from now on). */
export function createPaymentMethod(
  audit: IAuditContext,
  input: TPaymentMethodCreate,
): Promise<IPaymentMethodDto> {
  return mutate(() =>
    db.transaction(async tx => {
      if (await findCodeConflict(tx, input.code)) {
        throw duplicateCode();
      }
      if (await findNameConflict(tx, input.name)) {
        throw duplicateName();
      }
      const created = await tx.orm.public.PaymentMethod.create({
        name: input.name,
        code: input.code,
        description: input.description ?? null,
        sortOrder: input.sortOrder ?? 0,
        status: EntityStatus.Active,
      });
      await recordAudit(tx, audit, {
        action: PaymentMethodAuditAction.Created,
        entityType: PAYMENT_METHOD_AUDIT_ENTITY,
        entityId: created.id,
        entityLabel: created.name,
        changes: {
          name: { old: null, new: created.name },
          code: { old: null, new: created.code },
          description: { old: null, new: created.description },
          sortOrder: { old: null, new: created.sortOrder },
          status: { old: null, new: created.status },
        },
      });
      return toPaymentMethodDto(created, 0);
    }),
  );
}

/** PAY-03 — rename / re-describe / reorder. Transactions keep pointing at the same row. */
function updatePaymentMethodCommitted(
  audit: IAuditContext,
  id: string,
  input: TPaymentMethodUpdate,
): Promise<IPaymentMethodDto> {
  return mutate(async () => {
    const updated = await db.transaction(async tx => {
      const current = await lockPaymentMethod(tx, id);
      if (!current) {
        throw paymentMethodNotFound();
      }
      if (
        input.name !== undefined &&
        input.name.toLowerCase() !== current.name.toLowerCase() &&
        (await findNameConflict(tx, input.name, id))
      ) {
        throw duplicateName();
      }
      const next = {
        name: input.name ?? current.name,
        description: input.description === undefined ? current.description : input.description,
        sortOrder: input.sortOrder ?? current.sortOrder,
      };
      const changes: Record<string, { old: unknown; new: unknown }> = {};
      for (const field of ['name', 'description', 'sortOrder'] as const) {
        if (next[field] !== current[field]) {
          changes[field] = { old: current[field], new: next[field] };
        }
      }
      if (Object.keys(changes).length === 0) {
        return current; // nothing changed: no write, no audit row
      }
      const saved = await tx.orm.public.PaymentMethod.where({ id }).update(next);
      if (!saved) {
        throw paymentMethodNotFound();
      }
      await recordAudit(tx, audit, {
        action: PaymentMethodAuditAction.Updated,
        entityType: PAYMENT_METHOD_AUDIT_ENTITY,
        entityId: saved.id,
        entityLabel: saved.name,
        changes,
      });
      return saved;
    });
    return toPaymentMethodDto(updated, await usageOf(id));
  });
}

async function setStatus(
  audit: IAuditContext,
  id: string,
  target: typeof EntityStatus.Active | typeof EntityStatus.Inactive,
): Promise<{ id: string; updatedAt: Date }> {
  return mutate(() =>
    db.transaction(async tx => {
      const current = await lockPaymentMethod(tx, id);
      if (!current) {
        throw paymentMethodNotFound();
      }
      if (current.status === target) {
        throw target === EntityStatus.Inactive ? alreadyInactive() : alreadyActive();
      }
      const saved = await tx.orm.public.PaymentMethod.where({ id }).update({ status: target });
      if (!saved) {
        throw paymentMethodNotFound();
      }
      await recordAudit(tx, audit, {
        action:
          target === EntityStatus.Inactive
            ? PaymentMethodAuditAction.Deactivated
            : PaymentMethodAuditAction.Reactivated,
        entityType: PAYMENT_METHOD_AUDIT_ENTITY,
        entityId: saved.id,
        entityLabel: saved.name,
        changes: { status: { old: current.status, new: saved.status } },
      });
      return { id: saved.id, updatedAt: saved.updatedAt };
    }),
  );
}

/** PAY-04 — deactivate (never deletes; history keeps the method, new transactions refuse it). */
export async function deactivatePaymentMethod(
  audit: IAuditContext,
  id: string,
): Promise<{ id: string; isActive: false; deactivatedAt: string }> {
  const saved = await setStatus(audit, id, EntityStatus.Inactive);
  return { id: saved.id, isActive: false, deactivatedAt: saved.updatedAt.toISOString() };
}

/** PAY-05 — reactivate the same row (never creates a new method). */
export async function reactivatePaymentMethod(
  audit: IAuditContext,
  id: string,
): Promise<{ id: string; isActive: true; reactivatedAt: string }> {
  const saved = await setStatus(audit, id, EntityStatus.Active);
  return { id: saved.id, isActive: true, reactivatedAt: saved.updatedAt.toISOString() };
}

export const updatePaymentMethod = invalidatingSummaries(updatePaymentMethodCommitted);
