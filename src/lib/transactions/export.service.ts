import ExcelJS from 'exceljs';
import { PassThrough } from 'node:stream';

import { db } from '@/prisma/db';

import type { IAuditContext } from '../common/audit.service';
import { readTransactionConfig } from '../common/config';
import { ApiError } from '../common/errors';
import type { IActor } from '../common/http';
import { logger } from '../logger';

import { recordTransactionAudit } from './audit';
import { ErrorCode, ListScope, TransactionAuditAction } from './constants';
import { todayInZone, toZonedIso } from './date-range';
import { resolveFilters } from './filters';
import { formatMoney, formatQuantity } from './money';
import {
  countMatching,
  cursorOf,
  fetchRows,
  fetchRowsAfter,
  supportsKeyset,
  type IKeysetCursor,
  type ITransactionFilter,
  type ITransactionSort,
  type TTransactionRow,
} from './repository';
import type { TExportQuery } from './schemas';
import { isOwnOnly, requireAccess } from './scope.service';

const COLUMNS = [
  'Reference No',
  'Type',
  'Status',
  'Date',
  'Category',
  'Subcategory',
  'Item',
  'Customer',
  'Customer Phone',
  'Payee',
  'Quantity',
  'Unit Price',
  'Discount',
  'Total',
  'Payment Method',
  'Recorded By',
  'Refund Reason',
  'Remarks',
] as const;

type TExportRow = string[];

export interface IExportPlan {
  readonly format: 'csv' | 'xlsx';
  readonly filename: string;
  readonly contentType: string;
  readonly rowCount: number;
  readonly stream: ReadableStream<Uint8Array>;
}

function toExportRow(row: TTransactionRow, timeZone: string): TExportRow {
  return [
    row.referenceNo,
    row.type,
    row.status,
    toZonedIso(row.occurredAt, timeZone),
    row.category?.name ?? '',
    row.subcategory?.name ?? '',
    row.item?.name ?? '',
    row.customer?.name ?? '',
    row.customer?.phone ?? '',
    row.payeeName ?? '',
    formatQuantity(row.quantity),
    formatMoney(row.unitPrice),
    formatMoney(row.discountAmount),
    formatMoney(row.total),
    row.paymentMethod?.name ?? '',
    row.recordedBy?.name ?? '',
    row.refundReason ?? '',
    row.remarks ?? '',
  ];
}

/** Neutralises spreadsheet formula injection in user-entered text cells. */
const FORMULA_START = /^[=+\-@\t\r]/;
export const safeCell = (value: string): string =>
  FORMULA_START.test(value) ? `'${value}` : value;

/** A plain phone number ("+91 98765-43210", "(044) 2345 6789"): digits and separators only. */
const STRICT_PHONE = /^\+?[\d\s().-]{5,}$/;

/** Columns that hold user-entered free text and so need the formula guard. */
const FREE_TEXT_COLUMNS: ReadonlySet<string> = new Set([
  'Category',
  'Subcategory',
  'Item',
  'Customer',
  'Payee',
  'Payment Method',
  'Recorded By',
  'Refund Reason',
  'Remarks',
]);
const PHONE_COLUMN = 'Customer Phone';

/**
 * Applies the formula guard per column: free-text columns always; the phone column only when
 * it is not a strict phone number (so "+91 98765 43210" stays intact); system-generated and
 * numeric columns (reference, dates, amounts) are never altered.
 */
export const sanitizeRow = (row: readonly string[]): string[] =>
  row.map((cell, index) => {
    const column = COLUMNS[index];
    if (column === PHONE_COLUMN) {
      return STRICT_PHONE.test(cell) ? cell : safeCell(cell);
    }
    return column !== undefined && FREE_TEXT_COLUMNS.has(column) ? safeCell(cell) : cell;
  });

export const csvEscape = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

export const toCsvLine = (cells: readonly string[]): string =>
  `${cells.map(csvEscape).join(',')}\r\n`;

type TExportStatus = 'completed' | 'aborted' | 'failed';

/** Shared state of one export run: cancellation and how many data rows were really written. */
interface IExportRun {
  readonly abort: AbortController;
  written: number;
}

type TFinish = (status: TExportStatus) => Promise<void>;

/**
 * Reads the filtered rows page by page. Keyset paging on (sort column, id) keeps every page a
 * bounded index range scan instead of an ever-growing OFFSET; `createdAt` (not exactly
 * representable in JS) falls back to OFFSET. Stops as soon as the run is aborted.
 */
async function* pageRows(
  timeZone: string,
  filter: ITransactionFilter,
  sort: ITransactionSort,
  signal: AbortSignal,
): AsyncGenerator<TExportRow> {
  const pageSize = readTransactionConfig().exportPageSize;
  const keyset = supportsKeyset(sort);
  let cursor: IKeysetCursor | null = null;
  for (let offset = 0; !signal.aborted; offset += pageSize) {
    const rows = keyset
      ? await fetchRowsAfter(db, filter, sort, cursor, pageSize)
      : await fetchRows(db, filter, sort, offset, pageSize);
    for (const row of rows) {
      if (signal.aborted) {
        return;
      }
      yield toExportRow(row, timeZone);
    }
    const last = rows[rows.length - 1];
    if (!last || rows.length < pageSize) {
      return;
    }
    cursor = cursorOf(last, sort);
  }
}

function csvStream(
  rows: AsyncGenerator<TExportRow>,
  run: IExportRun,
  finish: TFinish,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let headerSent = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller): Promise<void> {
      try {
        if (!headerSent) {
          headerSent = true;
          // UTF-8 BOM so spreadsheet apps read non-ASCII names correctly.
          controller.enqueue(encoder.encode(`\uFEFF${toCsvLine(COLUMNS)}`));
          return;
        }
        const next = await rows.next();
        if (next.done) {
          controller.close();
          await finish(run.abort.signal.aborted ? 'aborted' : 'completed');
          return;
        }
        controller.enqueue(encoder.encode(toCsvLine(sanitizeRow(next.value))));
        run.written += 1;
      } catch (error) {
        await finish('failed');
        throw error;
      }
    },
    async cancel(): Promise<void> {
      run.abort.abort();
      await rows.return(undefined);
      await finish('aborted');
    },
  });
}

function xlsxStream(
  rows: AsyncGenerator<TExportRow>,
  run: IExportRun,
  finish: TFinish,
): ReadableStream<Uint8Array> {
  const output = new PassThrough();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: false });
  const sheet = workbook.addWorksheet('Transactions');
  sheet.addRow([...COLUMNS]).commit();

  const write = async (): Promise<void> => {
    for await (const row of rows) {
      sheet.addRow(sanitizeRow(row)).commit();
      run.written += 1;
    }
    if (run.abort.signal.aborted) {
      output.destroy();
      await finish('aborted');
      return;
    }
    await sheet.commit();
    await workbook.commit();
    await finish('completed');
  };
  write().catch(async (error: unknown) => {
    output.destroy(error instanceof Error ? error : new Error('XLSX export failed'));
    await finish('failed');
  });
  return new ReadableStream<Uint8Array>({
    start(controller): void {
      output.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
      output.on('end', () => controller.close());
      output.on('error', error => controller.error(error));
    },
    cancel(): void {
      run.abort.abort();
      output.destroy();
    },
  });
}

const buildFilename = (
  applied: Record<string, unknown>,
  timeZone: string,
  extension: string,
): string => {
  const today = todayInZone(new Date(), timeZone);
  const monthText = String(today.month).padStart(2, '0');
  const dayText = String(today.day).padStart(2, '0');
  const todayText = `${today.year}-${monthText}-${dayText}`;
  const dateText = (value: unknown): string | null =>
    typeof value === 'string' ? value.slice(0, 10) : null;
  const from = dateText(applied['dateFrom']);
  const to = dateText(applied['dateTo']) ?? todayText;
  const range = from ? `${from}_${to}` : to;
  return `gledflow-transactions-${range}.${extension}`;
};

const CONTENT_TYPES = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

/**
 * TXN-07: applies the same filter/scope resolution as the list (a caller without read access
 * gets the same 403), enforces the synchronous row ceiling, and returns a streaming body (rows
 * are paged, never buffered). `signal` (the request's) stops paging when the client goes away.
 *
 * Audit: `transaction.exported` is written up front (who asked for what, expected row count);
 * once the stream ends a `transaction.export_finished` row records the status and the rows
 * really written. Audit rows are append-only, hence two rows rather than an update.
 */
export async function prepareExport(
  actor: IActor,
  audit: IAuditContext,
  query: TExportQuery,
  signal?: AbortSignal,
): Promise<IExportPlan> {
  const access = requireAccess(actor.permissions, actor.userId);
  const scope = isOwnOnly(access) ? ListScope.Own : ListScope.All;
  const { filter, sort, applied } = resolveFilters(query, access, actor.userId, actor.timeZone);

  const rowCount = await countMatching(db, filter);
  const max = readTransactionConfig().exportMaxRows;
  if (rowCount > max) {
    throw new ApiError(
      422,
      ErrorCode.ExportTooLarge,
      `This export has ${rowCount} rows; the limit is ${max}. Narrow the filters and try again.`,
    );
  }

  await db.transaction(tx =>
    recordTransactionAudit(tx, audit, {
      action: TransactionAuditAction.Exported,
      entityId: null,
      entityLabel: null,
      metadata: { format: query.format, rowCount, scope, filters: applied },
    }),
  );

  const run: IExportRun = { abort: new AbortController(), written: 0 };
  if (signal) {
    if (signal.aborted) {
      run.abort.abort();
    } else {
      signal.addEventListener('abort', () => run.abort.abort(), { once: true });
    }
  }
  let finished = false;
  const finish: TFinish = async status => {
    if (finished) {
      return;
    }
    finished = true;
    try {
      await db.transaction(tx =>
        recordTransactionAudit(tx, audit, {
          action: TransactionAuditAction.ExportFinished,
          entityId: null,
          entityLabel: null,
          metadata: { format: query.format, status, rowCount: run.written, expectedRows: rowCount },
        }),
      );
    } catch (error) {
      logger.error('Could not record the export outcome', {
        requestId: audit.requestId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const rows = pageRows(actor.timeZone, filter, sort, run.abort.signal);
  return {
    format: query.format,
    filename: buildFilename(applied, actor.timeZone, query.format),
    contentType: CONTENT_TYPES[query.format],
    rowCount,
    stream: query.format === 'csv' ? csvStream(rows, run, finish) : xlsxStream(rows, run, finish),
  };
}
