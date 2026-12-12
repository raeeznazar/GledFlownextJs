import { canSeeFinancials } from '../dashboard/access';
import { ExpensePermission } from '../transactions/constants';

import { ReportType, type TReportType } from './constants';
import { reportForbidden } from './errors';

/**
 * `report:view` alone is not enough: every report is built from all-scope aggregates (analytics
 * ignores own-vs-all record scope), and the expense report also lists individual expenses.
 * We take the STRICTER of the two safe options so a report never shows more than the caller
 * could already read elsewhere:
 *  - every report needs the dashboard's financials pair (analytics:view + transaction:view_all);
 *  - the expense and profitability reports (they carry expense totals) also need
 *    expense:view_all, because expenses are governed by `expense:*`, not `transaction:*`.
 */
export function assertCanViewReport(
  permissions: readonly string[],
  reportType: TReportType,
): void {
  const needsExpenses = reportType !== ReportType.Revenue;
  if (
    !canSeeFinancials(permissions) ||
    (needsExpenses && !permissions.includes(ExpensePermission.ViewAll))
  ) {
    throw reportForbidden();
  }
}
