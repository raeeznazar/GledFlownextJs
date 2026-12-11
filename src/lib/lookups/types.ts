import type { TCompareBy, TGranularity } from '../analytics/constants';
import type { ILookupCategory } from '../categories/lookup-cache';
import type { TItemType } from '../items/constants';
import type { TDatePreset, TTransactionStatus, TTransactionType } from '../transactions/constants';

export interface IPaymentMethodOption {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
}

export interface IStaffOption {
  readonly id: string;
  readonly name: string;
}

export interface ILookupCategories {
  readonly income: readonly ILookupCategory[];
  readonly expense: readonly ILookupCategory[];
}

/** Content of GET /lookups, without the version hash that is derived from it. */
export interface ILookupPayload {
  readonly transactionTypes: readonly TTransactionType[];
  readonly transactionStatuses: readonly TTransactionStatus[];
  readonly itemTypes: readonly TItemType[];
  readonly datePresets: readonly TDatePreset[];
  readonly compareOptions: readonly TCompareBy[];
  readonly granularities: readonly TGranularity[];
  readonly paymentMethods: readonly IPaymentMethodOption[];
  readonly categories: ILookupCategories;
  /** Present only for callers holding `user:manage`; omitted (never empty) otherwise. */
  readonly staff?: readonly IStaffOption[];
}

export interface ILookups extends ILookupPayload {
  /** Content hash of the payload; also the ETag value. */
  readonly version: string;
}
