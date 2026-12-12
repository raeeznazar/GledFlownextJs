import { TransactionPermission } from "../transactions/constants";

import {
  CustomerPermission,
  CustomerSortField,
  type TCustomerSortField,
} from "./constants";

/**
 * Purchase statistics (totalPurchases, transactionCount, first/lastPurchaseAt) belong to the
 * customer record, so anyone who may view customers sees them, whatever their own transaction
 * scope. A caller with neither permission gets the fields omitted (never zeroed) and
 * statistic-based sorts fall back to name.
 */
export const canSeeCustomerStats = (permissions: readonly string[]): boolean =>
  permissions.includes(CustomerPermission.View) ||
  permissions.includes(TransactionPermission.ViewAll);

export const effectiveSortBy = (
  sortBy: TCustomerSortField,
  includeStats: boolean,
): TCustomerSortField => (includeStats ? sortBy : CustomerSortField.Name);
