import { createHash } from 'node:crypto';

import { CompareBy, Granularity } from '../analytics/constants';
import { getCachedLookups } from '../categories/lookup-cache';
import { LOOKUP_VERSION_HASH_LENGTH } from '../categories/constants';
import { ItemType } from '../items/constants';
import { DatePreset, TransactionStatus, TransactionType } from '../transactions/constants';

import { STAFF_LOOKUP_PERMISSION } from './constants';
import { listActivePaymentMethods, listActiveStaff } from './repository';
import type { ILookupPayload, ILookups, IStaffOption } from './types';

// Closed enums come straight from the modules that own and validate them, so a new value
// there shows up here (and is accepted by the matching API schemas) without a second edit.
const STATIC_LOOKUPS = {
  transactionTypes: Object.values(TransactionType),
  transactionStatuses: Object.values(TransactionStatus),
  itemTypes: Object.values(ItemType),
  datePresets: Object.values(DatePreset),
  compareOptions: Object.values(CompareBy),
  granularities: Object.values(Granularity),
} as const;

/**
 * Stable content hash. The payload is built with a fixed key order, so identical content
 * yields an identical version on every instance; callers with different sections get
 * different versions because their payloads differ.
 */
export const computeLookupVersion = (payload: ILookupPayload): string => {
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return `lk_${digest.slice(0, LOOKUP_VERSION_HASH_LENGTH)}`;
};

/** Builds the lookups visible to a caller holding `permissions`. */
export async function getLookups(permissions: readonly string[]): Promise<ILookups> {
  const canSeeStaff = permissions.includes(STAFF_LOOKUP_PERMISSION);
  const [{ categories }, paymentMethods, staff] = await Promise.all([
    getCachedLookups(),
    listActivePaymentMethods(),
    canSeeStaff
      ? listActiveStaff()
      : Promise.resolve<readonly IStaffOption[] | undefined>(undefined),
  ]);
  const payload: ILookupPayload = {
    ...STATIC_LOOKUPS,
    paymentMethods,
    categories,
    ...(staff ? { staff } : {}),
  };
  return { version: computeLookupVersion(payload), ...payload };
}
