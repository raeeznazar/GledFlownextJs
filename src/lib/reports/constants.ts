/** Shared constants for the Reports module (spec section 10, RPT-01 / RPT-02). */

import { CommonErrorCode } from '../common/errors';

export const ReportPermission = {
  View: 'report:view',
  Export: 'report:export',
} as const;

export const ReportType = {
  Revenue: 'revenue',
  Expense: 'expense',
  Profitability: 'profitability',
} as const;
export type TReportType = (typeof ReportType)[keyof typeof ReportType];

export const REPORT_TITLES: Record<TReportType, string> = {
  revenue: 'Revenue Report',
  expense: 'Expense Report',
  profitability: 'Profitability Report',
};

export const ExportFormat = { Csv: 'csv', Xlsx: 'xlsx', Pdf: 'pdf' } as const;
export type TExportFormat = (typeof ExportFormat)[keyof typeof ExportFormat];

export const EXPORT_CONTENT_TYPES: Record<TExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** Spec RPT-01: a report covers at most three years. */
export const MAX_REPORT_RANGE_YEARS = 3;
/** Spec RPT-01 automatic granularity: <= 45 days day, <= 18 months month, otherwise year. */
export const AUTO_DAY_MAX_DAYS = 45;
export const AUTO_MONTH_MAX_MONTHS = 18;

/** Rows per report section (every list is bounded; the spec has no paging for reports). */
export const REPORT_CATEGORY_LIMIT = 100;
export const REPORT_TOP_ITEMS_LIMIT = 10;
export const REPORT_LARGEST_EXPENSES_LIMIT = 10;
/** Subcategory table: one grouped query, biggest categories first, capped at this many rows. */
export const REPORT_SUBCATEGORY_ROWS = 200;
/** Profitability item table: at most this many items (ANL-04 pages of 100), by net revenue. */
export const REPORT_ITEM_TABLE_MAX = 500;

export const ReportAuditAction = { Exported: 'report.exported' } as const;
export const REPORT_AUDIT_ENTITY = 'report';

export const ReportErrorCode = {
  ...CommonErrorCode,
  ReportTypeNotFound: 'REPORT_TYPE_NOT_FOUND',
  DateRangeTooLarge: 'DATE_RANGE_TOO_LARGE',
  CostDataUnavailable: 'COST_DATA_UNAVAILABLE',
  RateLimited: 'RATE_LIMITED',
} as const;
