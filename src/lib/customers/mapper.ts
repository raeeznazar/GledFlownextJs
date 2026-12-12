import { EntityStatus, type TEntityStatus } from "../common/constants";
import { toZonedIso } from "../transactions/date-range";

import { canEditCustomer } from "./access";
import {
  CustomerAction,
  CustomerPermission,
  type TCustomerAction,
} from "./constants";
import type { ICustomerStatsRow } from "./stats.repository";

export interface ICustomerStatsDto {
  readonly totalPurchases: string;
  readonly transactionCount: number;
  readonly lastPurchaseAt: string | null;
  /** Always null in Phase 1: credit / payment status is Phase 2. */
  readonly outstandingAmount: null;
}

export interface ICustomerListItemDto {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly company: string | null;
  readonly status: TEntityStatus;
  /** Omitted when the caller lacks transaction:view_all (see stats-visibility). */
  readonly stats?: ICustomerStatsDto;
}

export interface ICustomerDetailDto extends ICustomerListItemDto {
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly createdBy: { id: string; name: string } | null;
  readonly firstPurchaseAt?: string | null;
  /** Actions the caller may take on this customer (permission + current status). */
  readonly allowedActions: TCustomerAction[];
}

/** Response of CUS-02: the stored columns, without purchase stats. */
export interface ICustomerCreatedDto {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly company: string | null;
  readonly notes: string | null;
  readonly status: TEntityStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const zoned = (value: Date | null, timeZone: string): string | null =>
  value ? toZonedIso(value, timeZone) : null;

export const toStats = (
  row: ICustomerStatsRow,
  timeZone: string,
): ICustomerStatsDto => ({
  totalPurchases: row.totalPurchases,
  transactionCount: row.transactionCount,
  lastPurchaseAt: zoned(row.lastPurchaseAt, timeZone),
  outstandingAmount: null,
});

export const toListItem = (
  row: ICustomerStatsRow,
  timeZone: string,
  includeStats = true,
): ICustomerListItemDto => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  email: row.email,
  company: row.company,
  status: row.status as TEntityStatus,
  ...(includeStats ? { stats: toStats(row, timeZone) } : {}),
});

/** Actions the caller's permissions allow for a customer in its current status. */
export const computeAllowedActions = (
  status: TEntityStatus,
  permissions: readonly string[],
  canEdit: boolean,
): TCustomerAction[] => {
  const actions: TCustomerAction[] = [];
  if (canEdit) {
    actions.push(CustomerAction.Edit);
  }
  if (permissions.includes(CustomerPermission.Deactivate)) {
    actions.push(
      status === EntityStatus.Active
        ? CustomerAction.Deactivate
        : CustomerAction.Reactivate,
    );
  }
  if (permissions.includes(CustomerPermission.Delete)) {
    actions.push(CustomerAction.Delete);
  }
  return actions;
};

/** CUS-03: list row + notes, createdAt, createdBy, firstPurchaseAt (+ updatedAt). */
export const toDetail = (
  row: ICustomerStatsRow,
  timeZone: string,
  createdBy: { id: string; name: string } | null,
  actor: { readonly userId: string; readonly permissions: readonly string[] },
  includeStats = true,
): ICustomerDetailDto => ({
  ...toListItem(row, timeZone, includeStats),
  notes: row.notes,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  createdBy,
  allowedActions: computeAllowedActions(
    row.status as TEntityStatus,
    actor.permissions,
    canEditCustomer(actor.permissions, actor.userId, row.createdById),
  ),
  ...(includeStats
    ? { firstPurchaseAt: zoned(row.firstPurchaseAt, timeZone) }
    : {}),
});
