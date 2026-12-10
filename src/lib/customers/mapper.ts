import type { TEntityStatus } from '../common/constants';
import { toZonedIso } from '../transactions/date-range';

import type { ICustomerStatsRow } from './stats.repository';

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
}

/** Response of CUS-02: the stored columns, without purchase stats. */
export interface ICustomerCreatedDto {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly notes: string | null;
  readonly status: TEntityStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const zoned = (value: Date | null, timeZone: string): string | null =>
  value ? toZonedIso(value, timeZone) : null;

export const toStats = (row: ICustomerStatsRow, timeZone: string): ICustomerStatsDto => ({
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
  status: row.status as TEntityStatus,
  ...(includeStats ? { stats: toStats(row, timeZone) } : {}),
});

/** CUS-03: list row + notes, createdAt, createdBy, firstPurchaseAt (+ updatedAt). */
export const toDetail = (
  row: ICustomerStatsRow,
  timeZone: string,
  createdBy: { id: string; name: string } | null,
  includeStats = true,
): ICustomerDetailDto => ({
  ...toListItem(row, timeZone, includeStats),
  notes: row.notes,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  createdBy,
  ...(includeStats ? { firstPurchaseAt: zoned(row.firstPurchaseAt, timeZone) } : {}),
});
