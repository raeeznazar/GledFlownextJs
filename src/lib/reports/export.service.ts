import { db } from '@/prisma/db';

import { recordAudit, type IAuditContext } from '../common/audit.service';

import {
  EXPORT_CONTENT_TYPES,
  ExportFormat,
  REPORT_AUDIT_ENTITY,
  ReportAuditAction,
  type TExportFormat,
  type TReportType,
} from './constants';
import { renderCsv } from './render-csv';
import { renderPdf } from './render-pdf';
import { renderXlsx } from './render-xlsx';
import { generateReport, type IReportActor } from './report.service';
import type { TReportExportQuery } from './schemas';

export interface IReportFile {
  readonly filename: string;
  readonly contentType: string;
  readonly body: Uint8Array;
}

export const reportFilename = (reportType: TReportType, format: TExportFormat): string =>
  `gledflow-${reportType}-report.${format}`;

async function render(
  format: TExportFormat,
  report: Awaited<ReturnType<typeof generateReport>>,
): Promise<Uint8Array> {
  switch (format) {
    case ExportFormat.Csv:
      return new TextEncoder().encode(renderCsv(report));
    case ExportFormat.Xlsx:
      return renderXlsx(report);
    default:
      return renderPdf(report);
  }
}

/**
 * RPT-02: renders the very document RPT-01 returns (same generator, no separate calculations)
 * and appends an audit row before the file is handed back.
 */
export async function exportReport(
  actor: IReportActor,
  audit: IAuditContext,
  reportType: TReportType,
  query: TReportExportQuery,
  now: Date = new Date(),
): Promise<IReportFile> {
  const { format, ...reportQuery } = query;
  const report = await generateReport(actor, reportType, reportQuery, now);
  const body = await render(format, report);
  await db.transaction(tx =>
    recordAudit(tx, audit, {
      action: ReportAuditAction.Exported,
      entityType: REPORT_AUDIT_ENTITY,
      entityId: null,
      entityLabel: reportType,
      metadata: {
        reportType,
        format,
        range: { from: report.range.from, to: report.range.to },
        compare: report.compareRange?.mode ?? 'none',
        granularity: report.granularity,
        bytes: body.byteLength,
      },
    }),
  );
  return { filename: reportFilename(reportType, format), contentType: EXPORT_CONTENT_TYPES[format], body };
}
