import { ApiError } from '../common/errors';

import {
  ErrorCode,
  ExpensePermission,
  ListScope,
  TransactionPermission,
  TransactionType,
  type TListScope,
  type TTransactionType,
} from './constants';

/** The permission set that governs one transaction type; refunds follow income. */
interface ITypePermissions {
  readonly ViewOwn: string;
  readonly ViewAll: string;
  readonly Create: string;
  readonly EditOwn: string;
  readonly EditAll: string;
  readonly CancelOwn: string;
  readonly CancelAll: string;
  readonly Delete: string;
}

/** Actions with a single permission; edit and cancel have `_own` and `_all` variants. */
export type TTypeAction = 'Create' | 'Delete';
export type TRowAction = 'Edit' | 'Cancel';

const permissionsOf = (type: TTransactionType): ITypePermissions =>
  type === TransactionType.Expense ? ExpensePermission : TransactionPermission;

const forbidden = (): ApiError =>
  new ApiError(403, ErrorCode.PermissionDenied, 'You do not have permission.');

/**
 * Resolves the record scope from the caller's effective permissions. `view_all` wins over
 * `view_own`; with neither there is no read access (null). Incomes and refunds are governed by
 * `transaction:*`, expenses by `expense:*`.
 */
export function resolveScope(
  permissions: readonly string[],
  type: TTransactionType = TransactionType.Income,
): TListScope | null {
  const keys = permissionsOf(type);
  if (permissions.includes(keys.ViewAll)) {
    return ListScope.All;
  }
  if (permissions.includes(keys.ViewOwn)) {
    return ListScope.Own;
  }
  return null;
}

/** The recorder id to force into queries; null means unrestricted. */
export const scopeUserId = (scope: TListScope, userId: string): string | null =>
  scope === ListScope.Own ? userId : null;

/** One slice of the rows a caller may read: these types, optionally only their own records. */
export interface IAccessGrant {
  readonly types: readonly TTransactionType[];
  /** Set when the caller may only see records they recorded. */
  readonly ownerId: string | null;
}

/** Every slice the caller may read; empty means no read access at all. */
export function resolveAccess(permissions: readonly string[], userId: string): IAccessGrant[] {
  const grants: IAccessGrant[] = [];
  const groups: Array<[TTransactionType[], TTransactionType]> = [
    [[TransactionType.Income, TransactionType.Refund], TransactionType.Income],
    [[TransactionType.Expense], TransactionType.Expense],
  ];
  for (const [types, governing] of groups) {
    const scope = resolveScope(permissions, governing);
    if (scope) {
      grants.push({ types, ownerId: scopeUserId(scope, userId) });
    }
  }
  return grants;
}

/** Like `resolveAccess`, but a caller with no read access gets the standard 403. */
export function requireAccess(permissions: readonly string[], userId: string): IAccessGrant[] {
  const grants = resolveAccess(permissions, userId);
  if (grants.length === 0) {
    throw forbidden();
  }
  return grants;
}

/** True when every readable slice is limited to the caller's own records. */
export const isOwnOnly = (grants: readonly IAccessGrant[]): boolean =>
  grants.every(grant => grant.ownerId !== null);

/** Throws 403 unless the caller holds the permission for `action` on this transaction type. */
export function assertCan(
  permissions: readonly string[],
  type: TTransactionType,
  action: TTypeAction,
): void {
  if (!permissions.includes(permissionsOf(type)[action])) {
    throw forbidden();
  }
}

/**
 * Whether the caller may edit or cancel this record: `_all` covers any record, `_own` only the
 * ones they recorded.
 */
export function canActOnRow(
  permissions: readonly string[],
  userId: string,
  row: { type: TTransactionType; recordedById: string },
  action: TRowAction,
): boolean {
  const keys = permissionsOf(row.type);
  const all = action === 'Edit' ? keys.EditAll : keys.CancelAll;
  const own = action === 'Edit' ? keys.EditOwn : keys.CancelOwn;
  return permissions.includes(all) || (permissions.includes(own) && row.recordedById === userId);
}

/** Throws 403 unless `canActOnRow`. */
export function assertCanActOnRow(
  permissions: readonly string[],
  userId: string,
  row: { type: TTransactionType; recordedById: string },
  action: TRowAction,
): void {
  if (!canActOnRow(permissions, userId, row, action)) {
    throw forbidden();
  }
}

/** Whether a record is readable under the caller's grants. */
export const canRead = (
  grants: readonly IAccessGrant[],
  row: { type: string; recordedById: string },
): boolean =>
  grants.some(
    grant =>
      grant.types.some(type => type === row.type) &&
      (grant.ownerId === null || grant.ownerId === row.recordedById),
  );
