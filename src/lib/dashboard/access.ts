import { TransactionPermission } from '../transactions/constants';

import { AnalyticsPermission } from './constants';

/** Financials need BOTH analytics:view and transaction:view_all (never role names). */
export const canSeeFinancials = (permissions: readonly string[]): boolean =>
  permissions.includes(AnalyticsPermission.View) &&
  permissions.includes(TransactionPermission.ViewAll);
