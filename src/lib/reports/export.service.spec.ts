import { beforeEach, describe, expect, it, vi } from 'vitest';

const tx = vi.hoisted(() => ({ marker: 'tx' }));
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
const generate = vi.hoisted(() => ({ generateReport: vi.fn() }));
const csv = vi.hoisted(() => ({ renderCsv: vi.fn() }));
const xlsx = vi.hoisted(() => ({ renderXlsx: vi.fn() }));
const pdf = vi.hoisted(() => ({ renderPdf: vi.fn() }));

vi.mock('@/prisma/db', () => ({
  db: { transaction: (work: (t: object) => unknown) => work(tx) },
}));
vi.mock('../common/audit.service', () => audit);
vi.mock('./report.service', () => generate);
vi.mock('./render-csv', () => csv);
vi.mock('./render-xlsx', () => xlsx);
vi.mock('./render-pdf', () => pdf);

import type { IAuditContext } from '../common/audit.service';

import { EXPORT_CONTENT_TYPES } from './constants';
import { exportReport, reportFilename } from './export.service';
import { sampleReport } from './fixtures';
import type { TReportExportQuery } from './schemas';

const actor = { userId: 'u1', timeZone: 'Asia/Kolkata', permissions: [] as string[] };
const context: IAuditContext = {
  actorId: 'u1',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const now = new Date('2026-09-23T06:00:00.000Z');
const baseQuery = { format: 'csv', period: 'this_month' } as unknown as TReportExportQuery;
const withFormat = (format: string) => ({ ...baseQuery, format }) as TReportExportQuery;

beforeEach(() => {
  vi.clearAllMocks();
  generate.generateReport.mockResolvedValue(sampleReport);
  csv.renderCsv.mockReturnValue('a,b');
  xlsx.renderXlsx.mockResolvedValue(new Uint8Array([1, 2, 3]));
  pdf.renderPdf.mockReturnValue(new Uint8Array([9, 9, 9, 9]));
});

describe('reportFilename', () => {
  it('combines the report type and the format', () => {
    expect(reportFilename('expense', 'xlsx')).toBe('gledflow-expense-report.xlsx');
  });
});

describe('exportReport', () => {
  it('generates the report without the format field', async () => {
    await exportReport(actor, context, 'expense', baseQuery, now);
    expect(generate.generateReport).toHaveBeenCalledWith(
      actor,
      'expense',
      { period: 'this_month' },
      now,
    );
  });

  it('encodes CSV output as UTF-8 bytes with the CSV content type', async () => {
    const file = await exportReport(actor, context, 'expense', baseQuery, now);
    expect(file.contentType).toBe(EXPORT_CONTENT_TYPES.csv);
    expect(file.filename).toBe('gledflow-expense-report.csv');
    expect(new TextDecoder().decode(file.body)).toBe('a,b');
  });

  it('uses the XLSX renderer for xlsx', async () => {
    const file = await exportReport(actor, context, 'expense', withFormat('xlsx'), now);
    expect(file.body).toEqual(new Uint8Array([1, 2, 3]));
    expect(file.contentType).toBe(EXPORT_CONTENT_TYPES.xlsx);
  });

  it('uses the PDF renderer for pdf', async () => {
    const file = await exportReport(actor, context, 'expense', withFormat('pdf'), now);
    expect(file.body).toEqual(new Uint8Array([9, 9, 9, 9]));
    expect(file.contentType).toBe(EXPORT_CONTENT_TYPES.pdf);
  });

  it('records an audit row in a transaction with the export details', async () => {
    await exportReport(actor, context, 'expense', withFormat('pdf'), now);
    expect(audit.recordAudit).toHaveBeenCalledWith(tx, context, {
      action: 'report.exported',
      entityType: 'report',
      entityId: null,
      entityLabel: 'expense',
      metadata: {
        reportType: 'expense',
        format: 'pdf',
        range: { from: '2026-09-01', to: '2026-09-23' },
        compare: 'previous_period',
        granularity: 'day',
        bytes: 4,
      },
    });
  });

  it('audits compare as none when the report has no comparison range', async () => {
    generate.generateReport.mockResolvedValue({ ...sampleReport, compareRange: null });
    await exportReport(actor, context, 'expense', baseQuery, now);
    expect(audit.recordAudit.mock.calls[0]?.[2].metadata.compare).toBe('none');
  });

  it('does not render or audit when report generation fails', async () => {
    generate.generateReport.mockRejectedValue(new Error('boom'));
    await expect(exportReport(actor, context, 'expense', baseQuery, now)).rejects.toThrow('boom');
    expect(csv.renderCsv).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('fails the export when the audit write fails', async () => {
    audit.recordAudit.mockRejectedValue(new Error('audit down'));
    await expect(exportReport(actor, context, 'expense', baseQuery, now)).rejects.toThrow(
      'audit down',
    );
  });
});
