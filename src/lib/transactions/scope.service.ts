import { ApiError } from '../common/errors';

import { ErrorCode, ListScope, TransactionPermission, type TListScope } from './constants';

/**
 * Resolves the record scope from the caller's effective permissions. `view_all` wins over
 * `view_own`; with neither there is no read access (null).
 */
export function resolveScope(permissions: readonly string[]): TListScope | null {
  if (permissions.includes(TransactionPermission.ViewAll)) {
    return ListScope.All;
  }
  if (permissions.includes(TransactionPermission.ViewOwn)) {
    return ListScope.Own;
  }
  return null;
}

/** The recorder id to force into queries; null means unrestricted. */
export const scopeUserId = (scope: TListScope, userId: string): string | null =>
  scope === ListScope.Own ? userId : null;

/** Like `resolveScope`, but a caller with no read access gets the standard 403. */
export function requireScope(permissions: readonly string[]): TListScope {
  const scope = resolveScope(permissions);
  if (!scope) {
    throw new ApiError(403, ErrorCode.PermissionDenied, 'You do not have permission.');
  }
  return scope;
}
