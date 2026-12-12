import { db } from "@/prisma/db";

import type { IAuditContext, IFieldChange } from "../common/audit.service";
import {
  EntityStatus,
  StatusFilter,
  type TEntityStatus,
} from "../common/constants";
import { isForeignKeyViolation } from "../common/db-helpers";
import { ApiError, CommonErrorCode } from "../common/errors";
import type { IActor } from "../common/http";
import { SortOrder, paginate, type IPageMeta } from "../common/pagination";
import { invalidatingSummaries } from "../dashboard/summary-cache";
import { loadUserRefs } from "../users/user-refs";

import { canEditCustomer } from "./access";
import { auditChange, recordCustomerAudit } from "./audit";
import { CustomerAuditAction, CustomerSortField } from "./constants";
import { canSeeCustomerStats, effectiveSortBy } from "./stats-visibility";
import {
  alreadyActive,
  alreadyInactive,
  customerInUse,
  customerNotFound,
  isPhoneUniqueViolation,
  phoneTaken,
} from "./errors";
import {
  toDetail,
  toListItem,
  type ICustomerCreatedDto,
  type ICustomerDetailDto,
  type ICustomerListItemDto,
} from "./mapper";
import type {
  TCustomerCreate,
  TCustomerListQuery,
  TCustomerUpdate,
} from "./schemas";
import { countCustomers, queryCustomerRows } from "./stats.repository";

type TActorTz = Pick<IActor, "userId" | "timeZone" | "permissions">;

async function findByPhone(
  phone: string,
  excludeId?: string,
): Promise<{ id: string } | null> {
  const row = await db.orm.public.Customer.where({ phone }).first();
  return row && row.id !== excludeId ? row : null;
}

/** Re-reads the customer through the shared statistics query (same formulas as the list). */
async function loadDetail(
  id: string,
  actor: TActorTz,
): Promise<ICustomerDetailDto> {
  const [row] = await queryCustomerRows(
    db,
    { id, status: StatusFilter.All, search: null },
    { sortBy: CustomerSortField.Name, sortOrder: SortOrder.Asc },
    1,
    0,
  );
  if (!row) {
    throw customerNotFound();
  }
  const refs = await loadUserRefs(db.orm, [row.createdById]);
  return toDetail(
    row,
    actor.timeZone,
    row.createdById ? (refs.get(row.createdById) ?? null) : null,
    actor,
    canSeeCustomerStats(actor.permissions),
  );
}

/** Maps a lost race on the phone unique index to CUSTOMER_PHONE_TAKEN (with the winner's id). */
async function guardPhoneRace<TResult>(
  phone: string | null | undefined,
  work: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await work();
  } catch (error: unknown) {
    if (phone && isPhoneUniqueViolation(error)) {
      throw phoneTaken((await findByPhone(phone))?.id ?? null);
    }
    throw error;
  }
}

/** CUS-01 */
export async function listCustomers(
  actor: TActorTz,
  query: TCustomerListQuery,
): Promise<{ items: ICustomerListItemDto[]; meta: IPageMeta }> {
  const filter = {
    id: null,
    status: query.status,
    search: query.search ?? null,
  };
  const includeStats = canSeeCustomerStats(actor.permissions);
  // Sorting by a purchase statistic would leak the hidden values' order: use name instead.
  const sortBy = effectiveSortBy(query.sortBy, includeStats);
  const { items, meta } = await paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy,
      sortOrder: query.sortOrder,
      appliedFilters: { status: filter.status, search: filter.search },
    },
    async ({ offset, limit }) => {
      const [rows, total] = await Promise.all([
        queryCustomerRows(
          db,
          filter,
          { sortBy, sortOrder: query.sortOrder },
          limit,
          offset,
        ),
        countCustomers(db, filter),
      ]);
      return {
        items: rows.map((row) => toListItem(row, actor.timeZone, includeStats)),
        total,
      };
    },
  );
  return { items, meta };
}

/** CUS-02 */
export async function createCustomer(
  audit: IAuditContext,
  input: TCustomerCreate,
): Promise<ICustomerCreatedDto> {
  const phone = input.phone ?? null;
  return guardPhoneRace(phone, () =>
    db.transaction(async (tx) => {
      if (phone) {
        const existing = await tx.orm.public.Customer.where({ phone }).first();
        if (existing) {
          throw phoneTaken(existing.id);
        }
      }
      const created = await tx.orm.public.Customer.create({
        name: input.name,
        phone,
        email: input.email ?? null,
        company: input.company ?? null,
        notes: input.notes ?? null,
        status: EntityStatus.Active,
        createdById: audit.actorId,
      });
      await recordCustomerAudit(tx, audit, {
        action: CustomerAuditAction.Created,
        entityId: created.id,
        entityLabel: created.name,
        changes: {
          name: auditChange("name", null, created.name),
          ...(created.phone
            ? { phone: auditChange("phone", null, created.phone) }
            : {}),
          ...(created.email
            ? { email: auditChange("email", null, created.email) }
            : {}),
        },
      });
      return {
        id: created.id,
        name: created.name,
        phone: created.phone,
        email: created.email,
        company: created.company,
        notes: created.notes,
        status: created.status,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      };
    }),
  );
}

/** CUS-03 (inactive customers stay readable). */
export async function getCustomer(
  actor: TActorTz,
  customerId: string,
): Promise<ICustomerDetailDto> {
  return loadDetail(customerId, actor);
}

/** CUS-04 */
async function updateCustomerCommitted(
  actor: TActorTz,
  audit: IAuditContext,
  customerId: string,
  input: TCustomerUpdate,
): Promise<ICustomerDetailDto> {
  await guardPhoneRace(input.phone, () =>
    db.transaction(async (tx) => {
      const current = await tx.orm.public.Customer.where({ id: customerId })
        .forNoKeyUpdate()
        .first();
      if (!current) {
        throw customerNotFound();
      }
      if (
        !canEditCustomer(actor.permissions, actor.userId, current.createdById)
      ) {
        throw new ApiError(
          403,
          CommonErrorCode.PermissionDenied,
          "You do not have permission to do this.",
        );
      }
      const changes: Record<string, IFieldChange> = {};
      const patch: Record<string, unknown> = {};
      for (const field of [
        "name",
        "phone",
        "email",
        "company",
        "notes",
      ] as const) {
        const next = input[field];
        if (next !== undefined && next !== current[field]) {
          patch[field] = next;
          // Phone, email and notes are personal data: the audit keeps only the field name.
          changes[field] = auditChange(field, current[field], next);
        }
      }
      if (Object.keys(patch).length === 0) {
        return;
      }
      if (typeof patch["phone"] === "string") {
        const clash = await tx.orm.public.Customer.where({
          phone: patch["phone"],
        }).first();
        if (clash && clash.id !== customerId) {
          throw phoneTaken(clash.id);
        }
      }
      const updated = await tx.orm.public.Customer.where({ id: customerId })
        // `patch` is assembled per changed column, so the ORM's exact update input is not nameable.
        .update({ ...patch, updatedById: audit.actorId } as never);
      if (!updated) {
        throw customerNotFound();
      }
      await recordCustomerAudit(tx, audit, {
        action: CustomerAuditAction.Updated,
        entityId: customerId,
        entityLabel: updated.name,
        changes,
      });
    }),
  );
  return loadDetail(customerId, actor);
}

async function setStatus(
  actor: TActorTz,
  audit: IAuditContext,
  customerId: string,
  target: TEntityStatus,
): Promise<ICustomerDetailDto> {
  await db.transaction(async (tx) => {
    const current = await tx.orm.public.Customer.where({ id: customerId })
      .forNoKeyUpdate()
      .first();
    if (!current) {
      throw customerNotFound();
    }
    if (current.status === target) {
      throw target === EntityStatus.Inactive
        ? alreadyInactive()
        : alreadyActive();
    }
    if (target === EntityStatus.Active && current.phone) {
      const clash = await tx.orm.public.Customer.where({
        phone: current.phone,
      }).first();
      if (clash && clash.id !== customerId) {
        throw phoneTaken(clash.id);
      }
    }
    const updated = await tx.orm.public.Customer.where({
      id: customerId,
    }).update({
      status: target,
      updatedById: audit.actorId,
    });
    if (!updated) {
      throw customerNotFound();
    }
    await recordCustomerAudit(tx, audit, {
      action:
        target === EntityStatus.Inactive
          ? CustomerAuditAction.Deactivated
          : CustomerAuditAction.Reactivated,
      entityId: customerId,
      entityLabel: updated.name,
      changes: { status: { old: current.status, new: updated.status } },
    });
  });
  return loadDetail(customerId, actor);
}

/** CUS-05 — never deletes; transactions keep their customer reference. */
export const deactivateCustomer = (
  actor: TActorTz,
  audit: IAuditContext,
  customerId: string,
): Promise<ICustomerDetailDto> =>
  setStatus(actor, audit, customerId, EntityStatus.Inactive);

/** CUS-06 */
export const reactivateCustomer = (
  actor: TActorTz,
  audit: IAuditContext,
  customerId: string,
): Promise<ICustomerDetailDto> =>
  setStatus(actor, audit, customerId, EntityStatus.Active);

/** CUS-07 — permanent delete, only for a customer no transaction references. */
export async function deleteCustomer(
  audit: IAuditContext,
  customerId: string,
): Promise<{ id: string; name: string }> {
  try {
    return await db.transaction(async (tx) => {
      const current = await tx.orm.public.Customer.where({ id: customerId })
        .forNoKeyUpdate()
        .first();
      if (!current) {
        throw customerNotFound();
      }
      const used = await tx.orm.public.Transaction.where({
        customerId,
      }).first();
      if (used) {
        throw customerInUse();
      }
      await tx.orm.public.Customer.where({ id: customerId }).delete();
      await recordCustomerAudit(tx, audit, {
        action: CustomerAuditAction.Deleted,
        entityId: customerId,
        entityLabel: current.name,
        changes: { name: auditChange("name", current.name, null) },
      });
      return { id: current.id, name: current.name };
    });
  } catch (error: unknown) {
    // A transaction recorded after the check (FK RESTRICT) is the same conflict.
    throw isForeignKeyViolation(error) ? customerInUse() : error;
  }
}

export const updateCustomer = invalidatingSummaries(updateCustomerCommitted);
