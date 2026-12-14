import { db } from '@/prisma/db';

import { diffFields, type IAuditContext } from '../common/audit.service';
import { readTransactionConfig } from '../common/config';
import { currentTime } from '../common/dates';
import type { TOrmHost, TTx } from '../common/db-helpers';
import { ApiError, validationFailed, type IFieldError } from '../common/errors';
import type { IActor } from '../common/http';
import { paginate, type IPageMeta } from '../common/pagination';
import { DetailCode } from '../common/validation';
import { invalidateDashboardSummaries } from '../dashboard/summary-cache';
import { assertBusinessDayOpen } from '../day-closings/guard';

import { recordTransactionAudit } from './audit';
import {
  ErrorCode,
  ListScope,
  TransactionAuditAction,
  TransactionStatus,
  TransactionType,
  type TListScope,
  type TTransactionType,
  type TTransactionStatus,
} from './constants';
import { yearInZone } from './date-range';
import { notFound } from './errors';
import { resolveFilters } from './filters';
import {
  hashRequest,
  runIdempotent,
  type IIdempotencyContext,
  type IIdempotentResult,
} from './idempotency.service';
import {
  toDetail,
  toListItem,
  toRefundSummary,
  type IRefundSummary,
  type TTransactionDetail,
  type TTransactionListItem,
} from './mapper';
import {
  calculateIncome,
  formatMoney,
  formatQuantity,
  toDecimal,
  ZERO,
  type TDecimal,
} from './money';
import { assertNotInFuture } from './occurred-at';
import { nextReferenceNo } from './reference-number.service';
import {
  CHECK_ALL_ACTIVE,
  validatePaymentMethod,
  validateReferences,
  type IActiveChecks,
} from './references';
import {
  countEdits,
  deleteIdempotencyKeysFor,
  findDetailById,
  countMatching,
  fetchRows,
  sumNetTotal,
  type ITransactionFilter,
  earliestActiveRefundAt,
  listRefundsOf,
  lockById,
  sumActiveRefunds,
} from './repository';
import type {
  TCancelInput,
  TEditInput,
  TExpenseCreate,
  TIncomeCreate,
  TListQuery,
  TRefundCreate,
} from './schemas';
import {
  assertCan,
  assertCanActOnRow,
  canRead,
  isOwnOnly,
  requireAccess,
  resolveScope,
} from './scope.service';

/** TXN-06 response: the new refund plus the original's refreshed status and summary. */
export interface IRefundResult {
  readonly refund: TTransactionDetail;
  readonly original: {
    readonly id: string;
    readonly status: TTransactionStatus;
    readonly refundSummary: IRefundSummary | null;
  };
}

export interface IIdempotencyInput {
  readonly key: string;
  readonly endpoint: string;
}

const maxTotal = (): TDecimal => toDecimal(readTransactionConfig().maxTotal);

const INCOME_EDITABLE = [
  'occurredAt',
  'categoryId',
  'subcategoryId',
  'itemId',
  'customerId',
  'quantity',
  'unitPrice',
  'discountAmount',
  'paymentMethodId',
  'remarks',
  'printBill',
] as const;
const EXPENSE_EDITABLE = [
  'occurredAt',
  'categoryId',
  'subcategoryId',
  'payeeName',
  'amount',
  'paymentMethodId',
  'remarks',
] as const;
const REFUND_EDITABLE = ['reason', 'remarks', 'paymentMethodId'] as const;

const EDITABLE_BY_TYPE: Record<string, readonly string[]> = {
  [TransactionType.Income]: INCOME_EDITABLE,
  [TransactionType.Expense]: EXPENSE_EDITABLE,
  [TransactionType.Refund]: REFUND_EDITABLE,
};

const outOfRange = (field: string, message: string): ApiError =>
  validationFailed([{ field, code: DetailCode.OutOfRange, message }]);

/** Record scope for mutations: users who can act but cannot view are limited to their own. */
const mutationScope = (actor: IActor, type: TTransactionType): TListScope =>
  resolveScope(actor.permissions, type) ?? ListScope.Own;

const isVisible = (row: { recordedById: string }, scope: TListScope, userId: string): boolean =>
  scope === ListScope.All || row.recordedById === userId;

export function statusForRefunds(total: TDecimal, refunded: TDecimal): TTransactionStatus {
  if (refunded.lte(ZERO)) {
    return TransactionStatus.Completed;
  }
  return refunded.lt(total) ? TransactionStatus.PartiallyRefunded : TransactionStatus.Refunded;
}

async function buildDetail(host: TOrmHost, id: string, actor: IActor): Promise<TTransactionDetail> {
  const row = await findDetailById(host, id);
  if (!row) {
    throw notFound();
  }
  const [refunds, editCount] = await Promise.all([
    row.type === TransactionType.Income ? listRefundsOf(host, id) : Promise.resolve([]),
    countEdits(host, id, TransactionAuditAction.Updated),
  ]);
  return toDetail(row, {
    timeZone: actor.timeZone,
    permissions: actor.permissions,
    userId: actor.userId,
    refunds,
    editCount,
  });
}

const idempotencyContext = (
  actor: IActor,
  input: IIdempotencyInput,
  body: unknown,
): IIdempotencyContext => ({
  userId: actor.userId,
  key: input.key,
  endpoint: input.endpoint,
  requestHash: hashRequest(body),
});

// ---- TXN-01 ---------------------------------------------------------------------------------

/** The page shows income, or expense when the Type filter is set to expense only. */
const totalTypeOf = (filter: ITransactionFilter): TTransactionType =>
  filter.types?.length === 1 && filter.types[0] === TransactionType.Expense
    ? TransactionType.Expense
    : TransactionType.Income;

export async function listTransactions(
  actor: IActor,
  query: TListQuery,
): Promise<{ items: TTransactionListItem[]; meta: IPageMeta }> {
  const access = requireAccess(actor.permissions, actor.userId);
  const scope = isOwnOnly(access) ? ListScope.Own : ListScope.All;
  const { filter, sort, applied } = resolveFilters(query, access, actor.userId, actor.timeZone);
  // Over the whole filtered set, not just this page, so the figure matches the filters above it.
  const totalType = totalTypeOf(filter);
  const typeTotal = {
    type: totalType,
    amount: formatMoney(await sumNetTotal(db, filter, totalType)),
  };
  return paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy: sort.sortBy,
      sortOrder: sort.sortOrder,
      appliedFilters: applied,
      extraMeta: { scope, typeTotal },
    },
    async ({ offset, limit: pageSize }) => {
      const [rows, total] = await Promise.all([
        fetchRows(db, filter, sort, offset, pageSize),
        countMatching(db, filter),
      ]);
      return { items: rows.map(item => toListItem(item, actor.timeZone)), total };
    },
  );
}

// ---- TXN-03 ---------------------------------------------------------------------------------

export async function getTransaction(actor: IActor, id: string): Promise<TTransactionDetail> {
  const access = requireAccess(actor.permissions, actor.userId);
  const row = await findDetailById(db, id);
  // 404 (not 403) for a record the caller may not read, so ids cannot be probed.
  if (!row || !canRead(access, row)) {
    throw notFound();
  }
  return buildDetail(db, id, actor);
}

// ---- TXN-02 ---------------------------------------------------------------------------------

function assertWithinLimits(subtotal: TDecimal, discount: TDecimal): TDecimal {
  if (subtotal.gt(maxTotal())) {
    throw outOfRange('unitPrice', 'The amount is too large.');
  }
  if (discount.gt(subtotal)) {
    throw outOfRange('discountAmount', 'The discount cannot be more than the subtotal.');
  }
  return subtotal.minus(discount);
}

async function createTransactionCommitted(
  actor: IActor,
  audit: IAuditContext,
  idempotency: IIdempotencyInput,
  input: TIncomeCreate | TExpenseCreate,
): Promise<IIdempotentResult<TTransactionDetail>> {
  assertCan(actor.permissions, input.type, 'Create');
  const context = idempotencyContext(actor, idempotency, input);
  const result = await db.transaction(tx =>
    runIdempotent(tx, context, async () => {
      const detail =
        input.type === TransactionType.Income
          ? await createIncome(tx, actor, audit, input)
          : await createExpense(tx, actor, audit, input);
      return { status: 201, data: detail };
    }),
  );
  return result;
}

/** Everything the insert needs, computed and validated without writing (see `prepareIncome`). */
export interface IPreparedIncome {
  readonly input: TIncomeCreate;
  readonly now: Date;
  readonly occurredAt: Date;
  readonly discount: string;
  readonly subtotal: TDecimal;
  readonly total: TDecimal;
  readonly itemStandardCost: string | null;
}

export interface IPreparedExpense {
  readonly input: TExpenseCreate;
  readonly now: Date;
  readonly occurredAt: Date;
  readonly amount: TDecimal;
}

/**
 * Read-only half of creating an income: every rule of TXN-02 that can reject the request.
 * It takes no reference-number lock, so a bulk import can validate a whole file first.
 */
export async function prepareIncome(
  tx: TTx,
  actor: IActor,
  input: TIncomeCreate,
  now: Date = currentTime(),
): Promise<IPreparedIncome> {
  const occurredAt = input.occurredAt ?? now;
  assertNotInFuture(occurredAt, now);
  await assertBusinessDayOpen(tx, occurredAt, actor.timeZone);

  const discount = input.discountAmount ?? '0.00';
  const { subtotal } = calculateIncome(input.quantity, input.unitPrice, '0.00');
  const total = assertWithinLimits(subtotal, toDecimal(discount));

  const { itemStandardCost } = await validateReferences(
    tx,
    {
      categoryId: input.categoryId,
      subcategoryId: input.subcategoryId ?? null,
      itemId: input.itemId ?? null,
      customerId: input.customerId ?? null,
      paymentMethodId: input.paymentMethodId,
    },
    CHECK_ALL_ACTIVE,
  );
  return { input, now, occurredAt, discount, subtotal, total, itemStandardCost };
}

/** Write half of creating an income; returns the new id. `referenceNo` is already reserved. */
export async function insertIncome(
  tx: TTx,
  actor: IActor,
  audit: IAuditContext,
  prepared: IPreparedIncome,
  referenceNo: string,
): Promise<string> {
  const { input, occurredAt, discount, subtotal, total, itemStandardCost } = prepared;
  const created = await tx.orm.public.Transaction.create({
    referenceNo,
    type: TransactionType.Income,
    status: TransactionStatus.Completed,
    occurredAt,
    categoryId: input.categoryId,
    subcategoryId: input.subcategoryId ?? null,
    itemId: input.itemId ?? null,
    customerId: input.customerId ?? null,
    payeeName: null,
    quantity: formatQuantity(input.quantity),
    unitPrice: formatMoney(input.unitPrice),
    subtotal: formatMoney(subtotal),
    discountAmount: formatMoney(discount),
    total: formatMoney(total),
    unitCost: itemStandardCost === null ? null : formatMoney(itemStandardCost),
    paymentMethodId: input.paymentMethodId,
    remarks: input.remarks ?? null,
    printBill: input.printBill ?? false,
    recordedById: actor.userId,
    version: 1,
  });

  await recordTransactionAudit(tx, audit, {
    action: TransactionAuditAction.Created,
    entityId: created.id,
    entityLabel: referenceNo,
    metadata: { type: TransactionType.Income, total: formatMoney(total) },
  });
  return created.id;
}

export async function createIncome(
  tx: TTx,
  actor: IActor,
  audit: IAuditContext,
  input: TIncomeCreate,
): Promise<TTransactionDetail> {
  const prepared = await prepareIncome(tx, actor, input);
  const referenceNo = await nextReferenceNo(
    tx,
    TransactionType.Income,
    yearInZone(prepared.now, actor.timeZone),
  );
  const id = await insertIncome(tx, actor, audit, prepared, referenceNo);
  return buildDetail(tx, id, actor);
}

/** Read-only half of creating an expense (see `prepareIncome`). */
export async function prepareExpense(
  tx: TTx,
  actor: IActor,
  input: TExpenseCreate,
  now: Date = currentTime(),
): Promise<IPreparedExpense> {
  const occurredAt = input.occurredAt ?? now;
  assertNotInFuture(occurredAt, now);
  await assertBusinessDayOpen(tx, occurredAt, actor.timeZone);

  const amount = toDecimal(input.amount);
  if (amount.gt(maxTotal())) {
    throw outOfRange('amount', 'The amount is too large.');
  }

  await validateReferences(
    tx,
    {
      categoryId: input.categoryId ?? null,
      subcategoryId: input.subcategoryId ?? null,
      itemId: null,
      customerId: null,
      paymentMethodId: input.paymentMethodId,
    },
    CHECK_ALL_ACTIVE,
  );
  return { input, now, occurredAt, amount };
}

/** Write half of creating an expense; returns the new id. */
export async function insertExpense(
  tx: TTx,
  actor: IActor,
  audit: IAuditContext,
  prepared: IPreparedExpense,
  referenceNo: string,
): Promise<string> {
  const { input, occurredAt, amount } = prepared;
  const created = await tx.orm.public.Transaction.create({
    referenceNo,
    type: TransactionType.Expense,
    status: TransactionStatus.Completed,
    occurredAt,
    categoryId: input.categoryId ?? null,
    subcategoryId: input.subcategoryId ?? null,
    itemId: null,
    customerId: null,
    payeeName: input.payeeName ? input.payeeName : null,
    quantity: '1',
    unitPrice: formatMoney(amount),
    subtotal: formatMoney(amount),
    discountAmount: '0.00',
    total: formatMoney(amount),
    unitCost: null,
    paymentMethodId: input.paymentMethodId,
    remarks: input.remarks ?? null,
    printBill: false,
    recordedById: actor.userId,
    version: 1,
  });

  await recordTransactionAudit(tx, audit, {
    action: TransactionAuditAction.Created,
    entityId: created.id,
    entityLabel: referenceNo,
    metadata: { type: TransactionType.Expense, total: formatMoney(amount) },
  });
  return created.id;
}

export async function createExpense(
  tx: TTx,
  actor: IActor,
  audit: IAuditContext,
  input: TExpenseCreate,
): Promise<TTransactionDetail> {
  const prepared = await prepareExpense(tx, actor, input);
  const referenceNo = await nextReferenceNo(
    tx,
    TransactionType.Expense,
    yearInZone(prepared.now, actor.timeZone),
  );
  const id = await insertExpense(tx, actor, audit, prepared, referenceNo);
  return buildDetail(tx, id, actor);
}

// ---- TXN-06 ---------------------------------------------------------------------------------

async function createRefundCommitted(
  actor: IActor,
  audit: IAuditContext,
  idempotency: IIdempotencyInput,
  originalId: string,
  input: TRefundCreate,
): Promise<IIdempotentResult<IRefundResult>> {
  const context = idempotencyContext(actor, idempotency, { originalId, ...input });
  return db.transaction(tx =>
    runIdempotent(tx, context, async () => {
      // 1. Lock the original income so concurrent refunds queue here.
      const original = await lockById(tx, originalId);
      if (!original || !isVisible(original, mutationScope(actor, original.type), actor.userId)) {
        throw notFound();
      }
      // 2-3. Must be an income that is not cancelled.
      if (original.type !== TransactionType.Income) {
        throw new ApiError(
          422,
          ErrorCode.RefundOriginalNotIncome,
          'Only income transactions can be refunded.',
        );
      }
      if (original.status === TransactionStatus.Cancelled) {
        throw new ApiError(
          409,
          ErrorCode.RefundOriginalCancelled,
          'A cancelled transaction cannot be refunded.',
        );
      }
      await validatePaymentMethod(tx, input.paymentMethodId, true);

      const now = currentTime();
      const requested = input.occurredAt ?? (now > original.occurredAt ? now : original.occurredAt);
      assertNotInFuture(requested, now);
      await assertBusinessDayOpen(tx, requested, actor.timeZone);
      if (requested < original.occurredAt) {
        throw outOfRange(
          'occurredAt',
          'The refund cannot be dated before the original transaction.',
        );
      }

      // 4-5. Remaining refundable amount is recomputed from the active refunds under the lock.
      const { refundedAmount } = await sumActiveRefunds(tx, original.id);
      const total = toDecimal(original.total);
      const refundable = total.minus(refundedAmount);
      const amount = toDecimal(input.amount);
      if (amount.gt(refundable)) {
        throw new ApiError(
          422,
          ErrorCode.RefundExceedsRefundable,
          'The refund amount is more than the refundable amount.',
          [
            {
              field: 'amount',
              code: DetailCode.OutOfRange,
              message: `At most ${formatMoney(refundable)} can still be refunded.`,
            } satisfies IFieldError,
          ],
        );
      }

      // 6-7. Reference + refund record (display fields copied from the original).
      const referenceNo = await nextReferenceNo(
        tx,
        TransactionType.Refund,
        yearInZone(now, actor.timeZone),
      );
      const refund = await tx.orm.public.Transaction.create({
        referenceNo,
        type: TransactionType.Refund,
        status: TransactionStatus.Completed,
        occurredAt: requested,
        categoryId: original.categoryId,
        subcategoryId: original.subcategoryId,
        itemId: original.itemId,
        customerId: original.customerId,
        payeeName: null,
        quantity: '1',
        unitPrice: formatMoney(amount),
        subtotal: formatMoney(amount),
        discountAmount: '0.00',
        total: formatMoney(amount),
        unitCost: null,
        paymentMethodId: input.paymentMethodId,
        originalTransactionId: original.id,
        refundReason: input.reason,
        remarks: input.remarks ?? null,
        printBill: false,
        recordedById: actor.userId,
        version: 1,
      });

      // 8-9. Maintain refunded_amount and the original's status.
      const newRefunded = refundedAmount.plus(amount);
      await tx.orm.public.Transaction.where({ id: original.id }).update({
        refundedAmount: formatMoney(newRefunded),
        status: statusForRefunds(total, newRefunded),
      });

      // 10. Audit (same DB transaction).
      await recordTransactionAudit(tx, audit, {
        action: TransactionAuditAction.RefundCreated,
        entityId: refund.id,
        entityLabel: referenceNo,
        reason: input.reason,
        metadata: {
          originalTransactionId: original.id,
          originalReferenceNo: original.referenceNo,
          amount: formatMoney(amount),
        },
      });

      const [refundDetail, originalAfter] = await Promise.all([
        buildDetail(tx, refund.id, actor),
        findDetailById(tx, original.id),
      ]);
      if (!originalAfter) {
        throw notFound();
      }
      return {
        status: 201,
        data: {
          refund: refundDetail,
          original: {
            id: originalAfter.id,
            status: originalAfter.status,
            refundSummary: toRefundSummary(originalAfter),
          },
        },
      };
    }),
  );
}

// ---- TXN-04 ---------------------------------------------------------------------------------

type TPatch = Record<string, unknown>;

const present = <TValue>(value: TValue | undefined, fallback: TValue): TValue =>
  value === undefined ? fallback : value;

function assertEditable(input: TEditInput, type: string): void {
  const allowed = EDITABLE_BY_TYPE[type] ?? [];
  const control = new Set(['version', 'editReason']);
  const rejected: IFieldError[] = Object.entries(input)
    .filter(([name, value]) => value !== undefined && !control.has(name) && !allowed.includes(name))
    .map(([name]) => ({
      field: name,
      code: DetailCode.NotAllowed,
      message: `This field cannot be edited on a ${type} transaction.`,
    }));
  if (rejected.length > 0) {
    throw validationFailed(rejected);
  }
}

const conflict = (row: { version: number }): ApiError =>
  new ApiError(
    409,
    ErrorCode.TransactionVersionConflict,
    'This transaction was changed by someone else. Reload it and try again.',
    { currentVersion: row.version },
  );

async function editTransactionCommitted(
  actor: IActor,
  audit: IAuditContext,
  id: string,
  input: TEditInput,
): Promise<TTransactionDetail> {
  return db.transaction(async tx => {
    const row = await lockById(tx, id);
    if (!row || !isVisible(row, mutationScope(actor, row.type), actor.userId)) {
      throw notFound();
    }
    assertCanActOnRow(actor.permissions, actor.userId, row, 'Edit');
    if (row.status === TransactionStatus.Cancelled) {
      throw new ApiError(
        409,
        ErrorCode.TransactionCancelled,
        'Cancelled transactions are read-only.',
      );
    }
    if (row.version !== input.version) {
      throw conflict(row);
    }
    assertEditable(input, row.type);

    const { patch, before, after } =
      row.type === TransactionType.Income
        ? await planIncomeEdit(tx, row, input)
        : row.type === TransactionType.Expense
          ? await planExpenseEdit(tx, row, input)
          : await planRefundEdit(tx, row, input);

    const changes = diffFields(before, after);
    if (Object.keys(changes).length === 0) {
      return buildDetail(tx, id, actor);
    }
    await assertBusinessDayOpen(tx, row.occurredAt, actor.timeZone);
    if (patch['occurredAt'] instanceof Date) {
      await assertBusinessDayOpen(tx, patch['occurredAt'], actor.timeZone);
    }

    const updated = await tx.orm.public.Transaction.where({ id, version: row.version })
      // `patch` is assembled per edited column, so the ORM's exact update input cannot be named.
      .update({ ...patch, version: row.version + 1, updatedById: actor.userId } as never);
    if (!updated) {
      throw conflict(row);
    }
    await recordTransactionAudit(tx, audit, {
      action: TransactionAuditAction.Updated,
      entityId: id,
      entityLabel: row.referenceNo,
      changes,
      reason: input.editReason ?? null,
    });
    return buildDetail(tx, id, actor);
  });
}

interface IEditPlan {
  readonly patch: TPatch;
  readonly before: Record<string, unknown>;
  readonly after: Record<string, unknown>;
}

type TLockedRow = NonNullable<Awaited<ReturnType<typeof lockById>>>;

function activeChecksFor(changed: Record<string, boolean>): IActiveChecks {
  return {
    category: changed['categoryId'] ?? false,
    subcategory: changed['subcategoryId'] ?? false,
    item: changed['itemId'] ?? false,
    customer: changed['customerId'] ?? false,
    paymentMethod: changed['paymentMethodId'] ?? false,
  };
}

async function assertNotAfterRefunds(tx: TTx, row: TLockedRow, occurredAt: Date): Promise<void> {
  if (occurredAt.getTime() === row.occurredAt.getTime()) {
    return;
  }
  const earliest = await earliestActiveRefundAt(tx, row.id);
  if (earliest && occurredAt > earliest) {
    throw outOfRange(
      'occurredAt',
      'The date cannot be after an existing refund of this transaction.',
    );
  }
}

async function planIncomeEdit(tx: TTx, row: TLockedRow, input: TEditInput): Promise<IEditPlan> {
  if (input.categoryId === null) {
    throw validationFailed([
      { field: 'categoryId', code: DetailCode.Required, message: 'An income needs a category.' },
    ]);
  }
  const now = currentTime();
  const next = {
    occurredAt: present(input.occurredAt, row.occurredAt),
    categoryId: present(input.categoryId, row.categoryId as string),
    subcategoryId: present(input.subcategoryId, row.subcategoryId),
    itemId: present(input.itemId, row.itemId),
    customerId: present(input.customerId, row.customerId),
    quantity: present(input.quantity, row.quantity),
    unitPrice: present(input.unitPrice, row.unitPrice),
    discountAmount: present(input.discountAmount, row.discountAmount),
    paymentMethodId: present(input.paymentMethodId, row.paymentMethodId),
    remarks: present(input.remarks, row.remarks),
    printBill: present(input.printBill, row.printBill),
  };

  if (next.occurredAt.getTime() !== row.occurredAt.getTime()) {
    assertNotInFuture(next.occurredAt, now);
    await assertNotAfterRefunds(tx, row, next.occurredAt);
  }
  const { subtotal } = calculateIncome(next.quantity, next.unitPrice, '0.00');
  const total = assertWithinLimits(subtotal, toDecimal(next.discountAmount));
  const refunded = toDecimal(row.refundedAmount);
  if (total.lt(refunded)) {
    throw new ApiError(
      422,
      ErrorCode.TotalBelowRefunded,
      'The total cannot be lower than the amount already refunded.',
      [
        {
          field: 'quantity',
          code: DetailCode.OutOfRange,
          message: `${formatMoney(refunded)} has already been refunded.`,
        } satisfies IFieldError,
      ],
    );
  }

  const changed = {
    categoryId: next.categoryId !== row.categoryId,
    subcategoryId: next.subcategoryId !== row.subcategoryId,
    itemId: next.itemId !== row.itemId,
    customerId: next.customerId !== row.customerId,
    paymentMethodId: next.paymentMethodId !== row.paymentMethodId,
  };
  const { itemStandardCost } = await validateReferences(
    tx,
    {
      categoryId: next.categoryId,
      subcategoryId: next.subcategoryId,
      itemId: next.itemId,
      customerId: next.customerId,
      paymentMethodId: next.paymentMethodId,
    },
    activeChecksFor(changed),
  );

  const status = statusForRefunds(total, refunded);
  const patch: TPatch = {
    occurredAt: next.occurredAt,
    categoryId: next.categoryId,
    subcategoryId: next.subcategoryId,
    itemId: next.itemId,
    customerId: next.customerId,
    quantity: formatQuantity(next.quantity),
    unitPrice: formatMoney(next.unitPrice),
    subtotal: formatMoney(subtotal),
    discountAmount: formatMoney(next.discountAmount),
    total: formatMoney(total),
    paymentMethodId: next.paymentMethodId,
    remarks: next.remarks,
    printBill: next.printBill,
    status,
  };
  if (changed.itemId) {
    // Cost is a snapshot: re-snapshot only when the item itself is changed.
    patch['unitCost'] =
      next.itemId && itemStandardCost !== null ? formatMoney(itemStandardCost) : null;
  }
  return {
    patch,
    before: {
      occurredAt: row.occurredAt.toISOString(),
      categoryId: row.categoryId,
      subcategoryId: row.subcategoryId,
      itemId: row.itemId,
      customerId: row.customerId,
      quantity: formatQuantity(row.quantity),
      unitPrice: formatMoney(row.unitPrice),
      subtotal: formatMoney(row.subtotal),
      discountAmount: formatMoney(row.discountAmount),
      total: formatMoney(row.total),
      paymentMethodId: row.paymentMethodId,
      remarks: row.remarks,
      printBill: row.printBill,
      status: row.status,
    },
    after: {
      occurredAt: next.occurredAt.toISOString(),
      categoryId: next.categoryId,
      subcategoryId: next.subcategoryId,
      itemId: next.itemId,
      customerId: next.customerId,
      quantity: formatQuantity(next.quantity),
      unitPrice: formatMoney(next.unitPrice),
      subtotal: formatMoney(subtotal),
      discountAmount: formatMoney(next.discountAmount),
      total: formatMoney(total),
      paymentMethodId: next.paymentMethodId,
      remarks: next.remarks,
      printBill: next.printBill,
      status,
    },
  };
}

async function planExpenseEdit(tx: TTx, row: TLockedRow, input: TEditInput): Promise<IEditPlan> {
  const now = currentTime();
  const next = {
    occurredAt: present(input.occurredAt, row.occurredAt),
    categoryId: present<string | null>(input.categoryId, row.categoryId),
    subcategoryId: present(input.subcategoryId, row.subcategoryId),
    payeeName: present(input.payeeName, row.payeeName),
    amount: toDecimal(present(input.amount, row.total)),
    paymentMethodId: present(input.paymentMethodId, row.paymentMethodId),
    remarks: present(input.remarks, row.remarks),
  };
  if (next.occurredAt.getTime() !== row.occurredAt.getTime()) {
    assertNotInFuture(next.occurredAt, now);
  }
  if (next.amount.gt(maxTotal())) {
    throw outOfRange('amount', 'The amount is too large.');
  }
  const changed = {
    categoryId: next.categoryId !== row.categoryId,
    subcategoryId: next.subcategoryId !== row.subcategoryId,
    paymentMethodId: next.paymentMethodId !== row.paymentMethodId,
  };
  await validateReferences(
    tx,
    {
      categoryId: next.categoryId,
      subcategoryId: next.subcategoryId,
      itemId: null,
      customerId: null,
      paymentMethodId: next.paymentMethodId,
    },
    activeChecksFor(changed),
  );
  const amount = formatMoney(next.amount);
  const payeeName = next.payeeName ? next.payeeName : null;
  const patch: TPatch = {
    occurredAt: next.occurredAt,
    categoryId: next.categoryId,
    subcategoryId: next.subcategoryId,
    payeeName,
    unitPrice: amount,
    subtotal: amount,
    total: amount,
    paymentMethodId: next.paymentMethodId,
    remarks: next.remarks,
  };
  return {
    patch,
    before: {
      occurredAt: row.occurredAt.toISOString(),
      categoryId: row.categoryId,
      subcategoryId: row.subcategoryId,
      payeeName: row.payeeName,
      amount: formatMoney(row.total),
      paymentMethodId: row.paymentMethodId,
      remarks: row.remarks,
    },
    after: {
      occurredAt: next.occurredAt.toISOString(),
      categoryId: next.categoryId,
      subcategoryId: next.subcategoryId,
      payeeName,
      amount,
      paymentMethodId: next.paymentMethodId,
      remarks: next.remarks,
    },
  };
}

async function planRefundEdit(tx: TTx, row: TLockedRow, input: TEditInput): Promise<IEditPlan> {
  const next = {
    reason: present(input.reason, row.refundReason),
    remarks: present(input.remarks, row.remarks),
    paymentMethodId: present(input.paymentMethodId, row.paymentMethodId),
  };
  if (next.paymentMethodId !== row.paymentMethodId) {
    await validatePaymentMethod(tx, next.paymentMethodId, true);
  }
  return {
    patch: {
      refundReason: next.reason,
      remarks: next.remarks,
      paymentMethodId: next.paymentMethodId,
    },
    before: {
      reason: row.refundReason,
      remarks: row.remarks,
      paymentMethodId: row.paymentMethodId,
    },
    after: { reason: next.reason, remarks: next.remarks, paymentMethodId: next.paymentMethodId },
  };
}

// ---- TXN-05 ---------------------------------------------------------------------------------

async function cancelTransactionCommitted(
  actor: IActor,
  audit: IAuditContext,
  id: string,
  input: TCancelInput,
): Promise<TTransactionDetail> {
  return db.transaction(async tx => {
    const peek = await tx.orm.public.Transaction.where({ id }).first();
    if (!peek || !isVisible(peek, mutationScope(actor, peek.type), actor.userId)) {
      throw notFound();
    }
    assertCanActOnRow(actor.permissions, actor.userId, peek, 'Cancel');
    // Lock order is always original -> child, matching the refund flow, so no deadlocks.
    const original =
      peek.type === TransactionType.Refund && peek.originalTransactionId
        ? await lockById(tx, peek.originalTransactionId)
        : null;
    const row = await lockById(tx, id);
    if (!row) {
      throw notFound();
    }
    if (row.status === TransactionStatus.Cancelled) {
      throw new ApiError(
        409,
        ErrorCode.TransactionAlreadyCancelled,
        'This transaction is already cancelled.',
      );
    }
    if (row.version !== input.version) {
      throw conflict(row);
    }
    await assertBusinessDayOpen(tx, row.occurredAt, actor.timeZone);
    if (row.type === TransactionType.Income) {
      const { activeCount } = await sumActiveRefunds(tx, row.id);
      if (activeCount > 0) {
        throw new ApiError(
          409,
          ErrorCode.TransactionHasActiveRefunds,
          'Cancel the refunds of this transaction first.',
        );
      }
    }

    const cancelledAt = currentTime();
    const updated = await tx.orm.public.Transaction.where({ id, version: row.version }).update({
      status: TransactionStatus.Cancelled,
      cancelledAt,
      cancelledById: actor.userId,
      cancelledReason: input.reason,
      updatedById: actor.userId,
      version: row.version + 1,
    });
    if (!updated) {
      throw conflict(row);
    }

    const metadata: Record<string, unknown> = { type: row.type };
    if (original) {
      // Recalculate the original's refunded amount and status from its remaining active refunds.
      const { refundedAmount } = await sumActiveRefunds(tx, original.id);
      const total = toDecimal(original.total);
      const status = statusForRefunds(total, refundedAmount);
      await tx.orm.public.Transaction.where({ id: original.id }).update({
        refundedAmount: formatMoney(refundedAmount),
        status,
      });
      metadata['originalTransactionId'] = original.id;
      metadata['originalStatus'] = status;
      metadata['originalRefundedAmount'] = formatMoney(refundedAmount);
    }

    await recordTransactionAudit(tx, audit, {
      action:
        row.type === TransactionType.Refund
          ? TransactionAuditAction.RefundCancelled
          : TransactionAuditAction.Cancelled,
      entityId: id,
      entityLabel: row.referenceNo,
      changes: { status: { old: row.status, new: TransactionStatus.Cancelled } },
      reason: input.reason,
      metadata,
    });
    return buildDetail(tx, id, actor);
  });
}

// ---- TXN-07 ---------------------------------------------------------------------------------

/**
 * Permanent delete (admin). An income with active refunds is refused: cancel or delete those
 * refunds first. Cancelled refunds no longer count toward anything, so they are removed with
 * their income, and the idempotency keys of every deleted create are dropped with them.
 */
async function deleteTransactionCommitted(
  actor: IActor,
  audit: IAuditContext,
  id: string,
): Promise<{ id: string; referenceNo: string }> {
  return db.transaction(async tx => {
    const peek = await tx.orm.public.Transaction.where({ id }).first();
    // Deliberately uses the view scope: `*:delete` depends on `*:view_*` in the catalog, but
    // legacy roles may hold delete without view. mutationScope then falls back to own-only, so
    // a delete never reaches a record the caller could not see.
    if (!peek || !isVisible(peek, mutationScope(actor, peek.type), actor.userId)) {
      throw notFound();
    }
    assertCan(actor.permissions, peek.type, 'Delete');
    // Same lock order as cancel (original -> child) so concurrent writes cannot deadlock.
    const original =
      peek.type === TransactionType.Refund && peek.originalTransactionId
        ? await lockById(tx, peek.originalTransactionId)
        : null;
    const row = await lockById(tx, id);
    if (!row) {
      throw notFound();
    }
    await assertBusinessDayOpen(tx, row.occurredAt, actor.timeZone);
    const children = await tx.orm.public.Transaction.where({ originalTransactionId: id }).all();
    if (children.some(child => child.status !== TransactionStatus.Cancelled)) {
      throw new ApiError(
        409,
        ErrorCode.TransactionHasRefunds,
        'Cancel or delete the active refunds of this transaction first.',
      );
    }
    const cancelledRefundIds = children.map(child => child.id);
    if (cancelledRefundIds.length > 0) {
      await tx.orm.public.Transaction.where({ originalTransactionId: id }).deleteAll();
    }

    await tx.orm.public.Transaction.where({ id }).delete();
    await deleteIdempotencyKeysFor(tx, [id, ...cancelledRefundIds]);

    const metadata: Record<string, unknown> = {
      type: row.type,
      status: row.status,
      total: row.total,
    };
    if (cancelledRefundIds.length > 0) {
      metadata['deletedCancelledRefundIds'] = cancelledRefundIds;
    }
    if (original) {
      metadata['originalTransactionId'] = original.id;
      // A cancelled original stays cancelled: recomputing would flip it back to completed.
      if (original.status !== TransactionStatus.Cancelled) {
        // The original's refunded amount and status follow its remaining active refunds.
        const { refundedAmount } = await sumActiveRefunds(tx, original.id);
        const status = statusForRefunds(toDecimal(original.total), refundedAmount);
        await tx.orm.public.Transaction.where({ id: original.id }).update({
          refundedAmount: formatMoney(refundedAmount),
          status,
        });
        metadata['originalStatus'] = status;
      }
    }
    await recordTransactionAudit(tx, audit, {
      action: TransactionAuditAction.Deleted,
      entityId: id,
      entityLabel: row.referenceNo,
      changes: {},
      metadata,
    });
    return { id, referenceNo: row.referenceNo };
  });
}

// ---- Dashboard cache ------------------------------------------------------------------------
// DSH-01 is cached for 30 s; every committed transaction write drops those summaries so the
// next read recomputes (failed/rolled-back writes throw before reaching the invalidation).

const invalidating =
  <TArgs extends unknown[], TResult>(
    write: (...args: TArgs) => Promise<TResult>,
  ): ((...args: TArgs) => Promise<TResult>) =>
  async (...args: TArgs): Promise<TResult> => {
    const result = await write(...args);
    invalidateDashboardSummaries();
    return result;
  };

export const createTransaction = invalidating(createTransactionCommitted);
export const createRefund = invalidating(createRefundCommitted);
export const editTransaction = invalidating(editTransactionCommitted);
export const cancelTransaction = invalidating(cancelTransactionCommitted);
export const deleteTransaction = invalidating(deleteTransactionCommitted);
