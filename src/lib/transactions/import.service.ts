import { createHash } from 'node:crypto';

import { logger } from '@/lib/logger';
import { db } from '@/prisma/db';

import { CategoryPermission } from '../categories/constants';
import { invalidateCategoryLookups } from '../categories/lookup-cache';
import { mapUniqueViolation } from '../categories/errors';
import type { IAuditContext } from '../common/audit.service';
import { readTransactionConfig } from '../common/config';
import { EntityStatus } from '../common/constants';
import { currentTime } from '../common/dates';
import type { TTx } from '../common/db-helpers';
import { ApiError } from '../common/errors';
import type { IActor } from '../common/http';
import { CustomerPermission } from '../customers/constants';
import { invalidateDashboardSummaries } from '../dashboard/summary-cache';

import { recordTransactionAudit } from './audit';
import { ErrorCode, TransactionAuditAction, TransactionType } from './constants';
import { yearInZone } from './date-range';
import {
  ImportColumn,
  MAX_AUDIT_FILE_NAME_LENGTH,
  MAX_REPORTED_IMPORT_ERRORS,
  MAX_REPORTED_NEW_NAMES,
  type IImportReport,
  type IImportRowError,
  type IRawImportRow,
  type TImportColumn,
} from './import-columns';
import {
  assertNotAlreadyImported,
  contentHashOf,
  lockFileImport,
  recordFileImport,
} from './import-dedupe';
import { assertImportFile, parseImportWorkbook } from './import-parser';
import {
  createNewMasterData,
  describeNewSubcategory,
  extendLookups,
  planNewMasterData,
  type IMasterDataSnapshot,
  type INewMasterData,
} from './import-master-data';
import {
  buildImportLookups,
  mapImportRows,
  toRowError,
  type IImportLookups,
  type IMappedImportRow,
} from './import-rows';
import {
  runIdempotent,
  type IIdempotencyContext,
  type IIdempotentResult,
} from './idempotency.service';
import { reserveReferenceNumbers } from './reference-number.service';
import { assertCan } from './scope.service';
import {
  insertExpense,
  insertIncome,
  prepareExpense,
  prepareIncome,
  type IPreparedExpense,
  type IPreparedIncome,
} from './transaction.service';

const IMPORT_ENDPOINT = 'POST /api/transactions/import';
const UNSAFE_FILE_NAME_CHARS = /[^\w.\- ()]/g;

export interface IImportInput {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly dryRun: boolean;
  /** Idempotency-Key header; required when `dryRun` is false. */
  readonly idempotencyKey: string | null;
}

type TPreparedRow =
  | {
      readonly type: typeof TransactionType.Income;
      readonly prepared: IPreparedIncome;
    }
  | {
      readonly type: typeof TransactionType.Expense;
      readonly prepared: IPreparedExpense;
    };

/** Thrown inside the transaction to roll it back while still returning the report. */
class ImportRollback extends Error {
  public constructor(public readonly report: IImportReport) {
    super('Import rolled back');
    this.name = 'ImportRollback';
  }
}

/** Which master-data tables the file actually refers to, so unused ones are not loaded. */
const usesColumn = (rows: readonly IRawImportRow[], column: TImportColumn): boolean =>
  rows.some(row => row.cells[column] !== undefined);

interface IImportData {
  /** Active records only: what a row may refer to. */
  readonly lookups: IImportLookups;
  /** Categories and subcategories in every status: what already owns a name. */
  readonly snapshot: IMasterDataSnapshot;
}

async function loadImportData(rows: readonly IRawImportRow[]): Promise<IImportData> {
  const active = { status: EntityStatus.Active };
  const orm = db.orm.public;
  const max = readTransactionConfig().importLookupMaxRows;
  const needs = (column: TImportColumn): boolean => usesColumn(rows, column);
  const [categories, subcategories, items, customers, paymentMethods] = await Promise.all([
    orm.Category.select('id', 'name', 'status').limit(max).all(),
    needs(ImportColumn.Subcategory)
      ? orm.Subcategory.select('id', 'categoryId', 'name', 'status').limit(max).all()
      : [],
    needs(ImportColumn.Item) ? orm.Item.where(active).select('id', 'name').limit(max).all() : [],
    needs(ImportColumn.Customer)
      ? orm.Customer.select('id', 'name', 'phone', 'status').limit(max).all()
      : [],
    orm.PaymentMethod.where(active).select('id', 'name').limit(max).all(),
  ]);
  const tables = { categories, subcategories, items, customers, paymentMethods };
  for (const [table, found] of Object.entries(tables)) {
    if (found.length >= max) {
      // Names beyond the limit are invisible to the import, so it may misjudge what exists.
      logger.warn('Import lookup limit reached', { table, limit: max });
    }
  }
  const isActive = (row: { status: string }): boolean => row.status === EntityStatus.Active;
  return {
    snapshot: { categories, subcategories, customers },
    lookups: buildImportLookups({
      categories: categories.filter(isActive),
      subcategories: subcategories.filter(isActive),
      items,
      customers: customers.filter(isActive),
      paymentMethods,
    }),
  };
}

const errorsOf = (rowNumber: number, error: ApiError): IImportRowError[] => {
  const details = Array.isArray(error.details) ? error.details : [];
  if (details.length === 0) {
    return [
      {
        row: rowNumber,
        column: null,
        code: error.code,
        message: error.message,
      },
    ];
  }
  return details.map(detail => toRowError(rowNumber, detail));
};

/** Every rule that can reject the row, without writing anything or locking a counter. */
async function prepareRow(
  tx: TTx,
  actor: IActor,
  row: IMappedImportRow,
  now: Date,
): Promise<TPreparedRow> {
  assertCan(actor.permissions, row.type, 'Create');
  if (row.input.type === TransactionType.Income) {
    return {
      type: TransactionType.Income,
      prepared: await prepareIncome(tx, actor, row.input, now),
    };
  }
  return {
    type: TransactionType.Expense,
    prepared: await prepareExpense(tx, actor, row.input, now),
  };
}

const takeNumber = (queue: string[]): string => {
  const next = queue.shift();
  if (next === undefined) {
    throw new Error('Reserved reference numbers ran out before the rows did.');
  }
  return next;
};

/**
 * Writes already-validated rows and returns the reference numbers they were given. Each type's
 * reference numbers are reserved with one counter update, so the counter lock is held only for
 * these quick inserts, never during validation. Rows are inserted in file order so the numbers
 * follow it.
 */
async function insertPrepared(
  tx: TTx,
  actor: IActor,
  audit: IAuditContext,
  rows: readonly TPreparedRow[],
  now: Date,
): Promise<readonly string[]> {
  const year = yearInZone(now, actor.timeZone);
  const countOf = (type: string): number => rows.filter(row => row.type === type).length;
  const [incomeNumbers, expenseNumbers] = await Promise.all([
    reserveReferenceNumbers(tx, TransactionType.Income, year, countOf(TransactionType.Income)),
    reserveReferenceNumbers(tx, TransactionType.Expense, year, countOf(TransactionType.Expense)),
  ]);
  const incomeQueue = [...incomeNumbers];
  const expenseQueue = [...expenseNumbers];
  for (const row of rows) {
    // Sequential on purpose: one transaction connection, and file order fixes the numbering.
    if (row.type === TransactionType.Income) {
      await insertIncome(tx, actor, audit, row.prepared, takeNumber(incomeQueue));
    } else {
      await insertExpense(tx, actor, audit, row.prepared, takeNumber(expenseQueue));
    }
  }
  return [...incomeNumbers, ...expenseNumbers];
}

const failedRowCount = (
  valid: readonly IMappedImportRow[],
  errors: readonly IImportRowError[],
): number => {
  const failed = new Set(errors.map(error => error.row));
  return valid.filter(row => failed.has(row.rowNumber)).length;
};

const buildReport = (
  dryRun: boolean,
  totalRows: number,
  valid: readonly IMappedImportRow[],
  errors: readonly IImportRowError[],
  newData: INewMasterData,
): IImportReport => {
  const isImported = !dryRun && errors.length === 0;
  const incomeRows = valid.filter(row => row.type === TransactionType.Income).length;
  return {
    dryRun,
    totalRows,
    validRows: valid.length - failedRowCount(valid, errors),
    importedRows: isImported ? valid.length : 0,
    incomeRows,
    expenseRows: valid.length - incomeRows,
    newCategories: newData.categories.slice(0, MAX_REPORTED_NEW_NAMES),
    newCustomers: newData.customers.slice(0, MAX_REPORTED_NEW_NAMES),
    newSubcategories: newData.subcategories
      .slice(0, MAX_REPORTED_NEW_NAMES)
      .map(describeNewSubcategory),
    newCategoryCount: newData.categories.length,
    newSubcategoryCount: newData.subcategories.length,
    newCustomerCount: newData.customers.length,
    errorCount: errors.length,
    errors: [...errors]
      .sort((left, right) => left.row - right.row)
      .slice(0, MAX_REPORTED_IMPORT_ERRORS),
  };
};

const assertNewRecordsWithinLimit = (newData: INewMasterData): void => {
  const total = newData.categories.length + newData.subcategories.length + newData.customers.length;
  const limit = readTransactionConfig().importMaxNewMasterData;
  if (total > limit) {
    throw new ApiError(
      422,
      ErrorCode.ImportTooManyNewRecords,
      `This file would create ${total} new categories, subcategories and customers ` +
        `(limit ${limit}). Check the names for typos, or create them first.`,
    );
  }
};

const safeFileName = (name: string): string =>
  name.replace(UNSAFE_FILE_NAME_CHARS, '_').slice(0, MAX_AUDIT_FILE_NAME_LENGTH);

const failedImport = (report: IImportReport): ApiError =>
  new ApiError(
    422,
    ErrorCode.ImportFailed,
    `Nothing was imported: ${report.errorCount} problem(s) found in the file.`,
    report.errors,
  );

/**
 * Bulk-imports income and expense rows from an .xlsx file, all or nothing.
 *
 * Phase 1 validates every row through the same rules as POST /api/transactions (references,
 * limits, closed days) without writing. A dry run stops there and rolls back, so it never takes
 * the reference-number lock and cannot hold up other sales. Phase 2 (real import only, no
 * errors) reserves the numbers and inserts, all in ONE database transaction.
 */
export async function importTransactions(
  actor: IActor,
  audit: IAuditContext,
  input: IImportInput,
): Promise<IIdempotentResult<IImportReport>> {
  assertImportFile(input.fileName, input.bytes);
  const { rows: rawRows, sheetType } = await parseImportWorkbook(input.bytes);
  const contentHash = contentHashOf(rawRows, sheetType);
  if (input.dryRun) {
    // Warn before the user confirms; the real import re-checks under a lock.
    await assertNotAlreadyImported(db, contentHash);
  }
  const data = await loadImportData(rawRows);
  const plan = planNewMasterData(rawRows, data.snapshot, {
    categories: actor.permissions.includes(CategoryPermission.Create),
    customers: actor.permissions.includes(CustomerPermission.Create),
  });

  assertNewRecordsWithinLimit(plan.newData);

  const attempt = async (tx: TTx): Promise<{ status: number; data: IImportReport }> => {
    const now = currentTime();
    if (!input.dryRun) {
      // First, so a concurrent upload of the same file waits here instead of doing the work.
      await lockFileImport(tx, contentHash);
    }
    // Created inside this transaction, so a dry run or a failed import leaves no trace of them.
    const created = await createNewMasterData(tx, audit, plan.newData, data.snapshot);
    const mapped = mapImportRows(
      rawRows,
      extendLookups(data.lookups, created),
      actor.timeZone,
      now,
      sheetType,
    );
    const planned = new Set(plan.errors.map(error => `${error.row}:${error.column}`));
    const errors = [
      ...plan.errors,
      ...mapped.errors.filter(error => !planned.has(`${error.row}:${error.column}`)),
    ];
    const prepared: TPreparedRow[] = [];
    for (const row of mapped.rows) {
      try {
        // Sequential on purpose: the validation queries share this transaction's connection.
        prepared.push(await prepareRow(tx, actor, row, now));
      } catch (error) {
        if (!(error instanceof ApiError)) {
          throw error;
        }
        errors.push(...errorsOf(row.rowNumber, error));
      }
    }
    const report = buildReport(input.dryRun, rawRows.length, mapped.rows, errors, plan.newData);
    if (input.dryRun || errors.length > 0) {
      throw new ImportRollback(report);
    }
    const referenceNos = await insertPrepared(tx, actor, audit, prepared, now);
    await recordFileImport(tx, actor.userId, contentHash, referenceNos);
    await recordTransactionAudit(tx, audit, {
      action: TransactionAuditAction.Imported,
      entityId: null,
      entityLabel: safeFileName(input.fileName),
      metadata: {
        rows: report.importedRows,
        income: report.incomeRows,
        expense: report.expenseRows,
      },
    });
    return { status: 201, data: report };
  };

  const context: IIdempotencyContext = {
    userId: actor.userId,
    key: input.idempotencyKey ?? '',
    endpoint: IMPORT_ENDPOINT,
    // The file's own bytes: the same key with a different file is a conflict, not a replay.
    requestHash: createHash('sha256').update(input.bytes).digest('hex'),
  };
  try {
    const result = await db.transaction(async tx =>
      input.dryRun
        ? { replayed: false, ...(await attempt(tx)) }
        : runIdempotent(tx, context, () => attempt(tx)),
    );
    invalidateDashboardSummaries();
    const { newCategoryCount, newSubcategoryCount } = result.data;
    if (!result.replayed && !input.dryRun && newCategoryCount + newSubcategoryCount > 0) {
      invalidateCategoryLookups();
    }
    return result;
  } catch (error) {
    if (!(error instanceof ImportRollback)) {
      // A concurrent category create can win the unique index between plan and insert.
      throw mapUniqueViolation(error);
    }
    if (input.dryRun) {
      return { replayed: false, status: 200, data: error.report };
    }
    throw failedImport(error.report);
  }
}
