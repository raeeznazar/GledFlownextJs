import { z } from 'zod';

import { checkRange, rangeFields } from '../analytics/schemas';
import { Granularity } from '../analytics/constants';
import { addCoded, DetailCode, parseQuery } from '../common/validation';

import { ExportFormat, ReportType, type TReportType } from './constants';
import { reportTypeNotFound } from './errors';

const GRANULARITIES = [Granularity.Day, Granularity.Week, Granularity.Month, Granularity.Year] as const;
const REPORT_TYPES = Object.values(ReportType) as [TReportType, ...TReportType[]];
const FORMATS = Object.values(ExportFormat) as [
  (typeof ExportFormat)[keyof typeof ExportFormat],
  ...(typeof ExportFormat)[keyof typeof ExportFormat][],
];

/** RPT-01 range fields (the analytics ones) plus an optional granularity (omitted = automatic). */
const reportFields = {
  ...rangeFields,
  granularity: z.enum(GRANULARITIES).optional(),
};

/** Unlike analytics, a report needs an explicit range, and `dateFrom > dateTo` is rejected here. */
function checkReportRange(
  value: { datePreset?: string; dateFrom?: string; dateTo?: string },
  ctx: z.RefinementCtx,
): void {
  checkRange(value, ctx);
  if (value.datePreset === undefined && value.dateFrom === undefined && value.dateTo === undefined) {
    addCoded(ctx, DetailCode.Required, 'Send datePreset, or dateFrom together with dateTo.');
  }
  if (value.dateFrom !== undefined && value.dateTo !== undefined && value.dateFrom > value.dateTo) {
    addCoded(ctx, DetailCode.OutOfRange, 'dateFrom must not be after dateTo.');
  }
}

export const reportQuerySchema = z.object(reportFields).superRefine(checkReportRange);

export const reportExportQuerySchema = z
  .object({ ...reportFields, format: z.enum(FORMATS) })
  .superRefine(checkReportRange);

/** Path parameter; an unknown type is a 404, not a validation error. */
export const reportTypeSchema = z.enum(REPORT_TYPES);

export type TReportQuery = z.output<typeof reportQuerySchema>;
export type TReportExportQuery = z.output<typeof reportExportQuerySchema>;

export function parseReportType(raw: string): TReportType {
  const result = reportTypeSchema.safeParse(raw);
  if (!result.success) {
    throw reportTypeNotFound();
  }
  return result.data;
}

export const parseReportQuery = (params: URLSearchParams): TReportQuery =>
  parseQuery(reportQuerySchema, params);

export const parseReportExportQuery = (params: URLSearchParams): TReportExportQuery =>
  parseQuery(reportExportQuerySchema, params);

// ---- Phase 2 (EXP-01 / EXP-02): schemas only, no routes or job table yet. ----------------------

const exportFilters = z
  .object({ ...reportFields })
  .strict()
  .superRefine(checkReportRange);

export const createExportBodySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('report'),
    reportType: z.enum(REPORT_TYPES),
    format: z.enum(FORMATS),
    filters: exportFilters,
  }),
  z.object({
    type: z.literal('transaction'),
    format: z.enum([ExportFormat.Csv, ExportFormat.Xlsx]),
    filters: z.record(z.string(), z.string()).default({}),
  }),
]);

export const exportIdSchema = z.string().uuid();
