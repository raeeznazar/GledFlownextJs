import {
  TransactionAction,
  TransactionPermission,
  TransactionStatus,
  TransactionType,
  type TTransactionAction,
} from './constants';
import { toZonedIso } from './date-range';
import { formatMoney, formatQuantity, toDecimal, ZERO, type TDecimal } from './money';
import type { TTransactionRow } from './repository';
import { canActOnRow } from './scope.service';

type TRefundRow = {
  readonly id: string;
  readonly referenceNo: string;
  readonly total: string;
  readonly status: string;
  readonly occurredAt: Date;
  readonly refundReason: string | null;
};

export interface IDetailContext {
  readonly timeZone: string;
  readonly permissions: readonly string[];
  readonly userId: string;
  readonly refunds: readonly TRefundRow[];
  readonly editCount: number;
}

interface INamedRef {
  readonly id: string;
  readonly name: string;
}

/** TransactionListItem (spec 5.4). */
export interface ITransactionListItem {
  readonly id: string;
  readonly referenceNo: string;
  readonly type: TTransactionRow['type'];
  readonly status: TTransactionRow['status'];
  readonly occurredAt: string;
  readonly total: string;
  readonly category: INamedRef | null;
  readonly subcategory: INamedRef | null;
  readonly item: (INamedRef & { readonly itemType: string }) | null;
  readonly customer: INamedRef | null;
  readonly payeeName: string | null;
  readonly paymentMethod: INamedRef | null;
  readonly recordedBy: INamedRef | null;
}

export interface IRefundSummary {
  readonly refundedAmount: string;
  readonly refundableAmount: string;
}

export interface IRefundLine {
  readonly id: string;
  readonly referenceNo: string;
  readonly amount: string;
  readonly status: string;
  readonly occurredAt: string;
  readonly reason: string | null;
}

/** TransactionDetail (spec TXN-03). */
export interface ITransactionDetail {
  readonly id: string;
  readonly referenceNo: string;
  readonly type: TTransactionRow['type'];
  readonly status: TTransactionRow['status'];
  readonly occurredAt: string;
  readonly category: TTransactionRow['category'];
  readonly subcategory: TTransactionRow['subcategory'];
  readonly item: TTransactionRow['item'];
  readonly customer: TTransactionRow['customer'];
  readonly payeeName: string | null;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly subtotal: string;
  readonly discountAmount: string;
  readonly total: string;
  readonly paymentMethod: TTransactionRow['paymentMethod'];
  readonly reason: string | null;
  readonly remarks: string | null;
  readonly printBill: boolean;
  readonly recordedBy: TTransactionRow['recordedBy'];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly updatedBy: TTransactionRow['updatedBy'];
  readonly editCount: number;
  readonly version: number;
  readonly refundSummary: IRefundSummary | null;
  readonly refunds: IRefundLine[];
  readonly originalTransaction: {
    readonly id: string;
    readonly referenceNo: string;
    readonly total: string;
    readonly occurredAt: string;
  } | null;
  readonly cancellation: {
    readonly cancelledAt: string | null;
    readonly cancelledBy: TTransactionRow['cancelledBy'];
    readonly reason: string | null;
  } | null;
  readonly allowedActions: TTransactionAction[];
}

const ref = <TValue extends object>(value: TValue | null): TValue | null => value ?? null;

/** TransactionListItem (spec 5.4). Refunds already carry the original's display fields. */
export function toListItem(row: TTransactionRow, timeZone: string): ITransactionListItem {
  return {
    id: row.id,
    referenceNo: row.referenceNo,
    type: row.type,
    status: row.status,
    occurredAt: toZonedIso(row.occurredAt, timeZone),
    total: formatMoney(row.total),
    category: row.category ? { id: row.category.id, name: row.category.name } : null,
    subcategory: row.subcategory ? { id: row.subcategory.id, name: row.subcategory.name } : null,
    item: row.item ? { id: row.item.id, name: row.item.name, itemType: row.item.itemType } : null,
    customer: row.customer ? { id: row.customer.id, name: row.customer.name } : null,
    payeeName: row.payeeName,
    paymentMethod: row.paymentMethod
      ? { id: row.paymentMethod.id, name: row.paymentMethod.name }
      : null,
    recordedBy: row.recordedBy ? { id: row.recordedBy.id, name: row.recordedBy.name } : null,
  };
}

export const refundableAmountOf = (row: {
  total: string;
  refundedAmount: string;
  status: string;
  type: string;
}): TDecimal =>
  row.type === TransactionType.Income && row.status !== TransactionStatus.Cancelled
    ? toDecimal(row.total).minus(toDecimal(row.refundedAmount))
    : ZERO;

/** Actions the drawer may render, derived from permissions and state (spec TXN-03). */
export function computeAllowedActions(
  row: TTransactionRow,
  permissions: readonly string[],
  activeRefundCount: number,
  userId: string,
): TTransactionAction[] {
  if (row.status === TransactionStatus.Cancelled) {
    return [];
  }
  const actions: TTransactionAction[] = [];
  if (canActOnRow(permissions, userId, row, 'Edit')) {
    actions.push(TransactionAction.Edit);
  }
  if (canActOnRow(permissions, userId, row, 'Cancel')) {
    actions.push(
      row.type === TransactionType.Income && activeRefundCount > 0
        ? TransactionAction.CancelBlockedByRefunds
        : TransactionAction.Cancel,
    );
  }
  if (permissions.includes(TransactionPermission.Refund) && refundableAmountOf(row).gt(0)) {
    actions.push(TransactionAction.Refund);
  }
  return actions;
}

export const toRefundSummary = (row: TTransactionRow): IRefundSummary | null =>
  row.type === TransactionType.Income
    ? {
        refundedAmount: formatMoney(row.refundedAmount),
        refundableAmount: formatMoney(refundableAmountOf(row)),
      }
    : null;

/** TransactionDetail (spec TXN-03). Never exposes credential-bearing user fields. */
export function toDetail(row: TTransactionRow, context: IDetailContext): ITransactionDetail {
  const { timeZone, permissions, userId, refunds, editCount } = context;
  const isIncome = row.type === TransactionType.Income;
  const activeRefundCount = refunds.filter(
    refund => refund.status !== TransactionStatus.Cancelled,
  ).length;
  return {
    id: row.id,
    referenceNo: row.referenceNo,
    type: row.type,
    status: row.status,
    occurredAt: toZonedIso(row.occurredAt, timeZone),
    category: ref(row.category),
    subcategory: ref(row.subcategory),
    item: ref(row.item),
    customer: ref(row.customer),
    payeeName: row.payeeName,
    quantity: formatQuantity(row.quantity),
    unitPrice: formatMoney(row.unitPrice),
    subtotal: formatMoney(row.subtotal),
    discountAmount: formatMoney(row.discountAmount),
    total: formatMoney(row.total),
    paymentMethod: ref(row.paymentMethod),
    reason: row.refundReason,
    remarks: row.remarks,
    printBill: row.printBill,
    recordedBy: ref(row.recordedBy),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: ref(row.updatedBy),
    editCount,
    version: row.version,
    refundSummary: toRefundSummary(row),
    refunds: isIncome
      ? refunds.map(refund => ({
          id: refund.id,
          referenceNo: refund.referenceNo,
          amount: formatMoney(refund.total),
          status: refund.status,
          occurredAt: toZonedIso(refund.occurredAt, timeZone),
          reason: refund.refundReason,
        }))
      : [],
    originalTransaction: row.originalTransaction
      ? {
          id: row.originalTransaction.id,
          referenceNo: row.originalTransaction.referenceNo,
          total: formatMoney(row.originalTransaction.total),
          occurredAt: toZonedIso(row.originalTransaction.occurredAt, timeZone),
        }
      : null,
    cancellation:
      row.status === TransactionStatus.Cancelled
        ? {
            cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
            cancelledBy: ref(row.cancelledBy),
            reason: row.cancelledReason,
          }
        : null,
    allowedActions: computeAllowedActions(row, permissions, activeRefundCount, userId),
  };
}

export type TTransactionDetail = ITransactionDetail;
export type TTransactionListItem = ITransactionListItem;
