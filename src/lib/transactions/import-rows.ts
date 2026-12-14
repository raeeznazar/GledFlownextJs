import { isRealCalendarDate } from '../common/dates';
import type { IFieldError } from '../common/errors';
import { DetailCode, zodToDetails } from '../common/validation';
import { normalizePhoneToE164 } from '../users/phone';

import { TransactionType, type TTransactionType } from './constants';
import { parseYmd, startOfZonedDay, toZonedIso } from './date-range';
import {
  DEFAULT_IMPORT_TIME,
  ImportColumn,
  type IImportRowError,
  type IRawImportRow,
  type TImportColumn,
} from './import-columns';
import {
  expenseCreateSchema,
  incomeCreateSchema,
  type TExpenseCreate,
  type TIncomeCreate,
} from './schemas';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_PATTERN = /^(\d{4}-\d{2}-\d{2})[ T](.+)$/;
const TIME_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

export interface IImportLookups {
  /** Lower-cased name to id. */
  readonly categories: ReadonlyMap<string, string>;
  /** `<categoryId>|<lower-cased name>` to id: subcategory names repeat across categories. */
  readonly subcategories: ReadonlyMap<string, string>;
  readonly items: ReadonlyMap<string, string>;
  /** Lower-cased name or E.164 phone to every matching id (customer names are not unique). */
  readonly customers: ReadonlyMap<string, readonly string[]>;
  readonly paymentMethods: ReadonlyMap<string, string>;
}

export interface IImportLookupSource {
  readonly categories: readonly { id: string; name: string }[];
  readonly subcategories: readonly { id: string; categoryId: string; name: string }[];
  readonly items: readonly { id: string; name: string }[];
  readonly customers: readonly { id: string; name: string; phone: string | null }[];
  readonly paymentMethods: readonly { id: string; name: string }[];
}

export interface IMappedImportRow {
  readonly rowNumber: number;
  readonly type: TTransactionType;
  readonly input: TIncomeCreate | TExpenseCreate;
}

export interface IMapResult {
  readonly rows: readonly IMappedImportRow[];
  readonly errors: readonly IImportRowError[];
}

export const nameKey = (value: string): string => value.trim().toLowerCase();

export const subcategoryKey = (categoryId: string, name: string): string =>
  `${categoryId}|${nameKey(name)}`;

const nameMap = (entries: readonly { id: string; name: string }[]): Map<string, string> =>
  new Map(entries.map(entry => [nameKey(entry.name), entry.id]));

export function buildImportLookups(source: IImportLookupSource): IImportLookups {
  const customers = new Map<string, string[]>();
  const addCustomer = (key: string, id: string): void => {
    customers.set(key, [...(customers.get(key) ?? []), id]);
  };
  for (const customer of source.customers) {
    addCustomer(nameKey(customer.name), customer.id);
    if (customer.phone) {
      addCustomer(customer.phone, customer.id);
    }
  }
  return {
    categories: nameMap(source.categories),
    subcategories: new Map(
      source.subcategories.map(row => [subcategoryKey(row.categoryId, row.name), row.id]),
    ),
    items: nameMap(source.items),
    customers,
    paymentMethods: nameMap(source.paymentMethods),
  };
}

/** API field (as validation reports it) to the spreadsheet column the user has to fix. */
const FIELD_COLUMNS: Readonly<Record<string, TImportColumn>> = {
  type: ImportColumn.Type,
  occurredAt: ImportColumn.Date,
  categoryId: ImportColumn.Category,
  subcategoryId: ImportColumn.Subcategory,
  itemId: ImportColumn.Item,
  customerId: ImportColumn.Customer,
  quantity: ImportColumn.Quantity,
  unitPrice: ImportColumn.UnitPrice,
  discountAmount: ImportColumn.Discount,
  amount: ImportColumn.Amount,
  payeeName: ImportColumn.Payee,
  paymentMethodId: ImportColumn.PaymentMethod,
  remarks: ImportColumn.Remarks,
};

export const columnForField = (field: string): TImportColumn | null => FIELD_COLUMNS[field] ?? null;

export const toRowError = (row: number, detail: IFieldError): IImportRowError => ({
  row,
  column: columnForField(detail.field),
  code: detail.code,
  message: detail.message,
});

const columnError = (
  row: number,
  column: TImportColumn,
  code: string,
  message: string,
): IImportRowError => ({ row, column, code, message });

/** Local calendar day plus clock time in the business time zone, as an ISO string. */
function toOccurredAt(date: string, time: string, timeZone: string): string | null {
  if (!DATE_PATTERN.test(date) || !isRealCalendarDate(date)) {
    return null;
  }
  const match = TIME_PATTERN.exec(time);
  if (!match) {
    return null;
  }
  const minutes = Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
  const instant = new Date(
    startOfZonedDay(parseYmd(date), timeZone).getTime() + minutes * MS_PER_MINUTE,
  );
  return toZonedIso(instant, timeZone);
}

/** A row without a time defaults to midday, or to now when midday of that day is still ahead. */
function resolveOccurredAt(
  date: string,
  time: string | undefined,
  timeZone: string,
  now: Date,
): string | null {
  if (time !== undefined) {
    return toOccurredAt(date, time, timeZone);
  }
  const midday = toOccurredAt(date, DEFAULT_IMPORT_TIME, timeZone);
  return midday !== null && new Date(midday).getTime() > now.getTime()
    ? toZonedIso(now, timeZone)
    : midday;
}

interface IResolveContext {
  readonly row: IRawImportRow;
  readonly lookups: IImportLookups;
  readonly errors: IImportRowError[];
}

const notFound = (column: TImportColumn, value: string): string =>
  `"${value}" was not found or is inactive (column ${column}).`;

function resolveByName(
  context: IResolveContext,
  column: TImportColumn,
  source: ReadonlyMap<string, string>,
): string | undefined {
  const value = context.row.cells[column];
  if (value === undefined) {
    return undefined;
  }
  const id = source.get(nameKey(value));
  if (id === undefined) {
    context.errors.push(
      columnError(
        context.row.rowNumber,
        column,
        DetailCode.NotFoundOrInactive,
        notFound(column, value),
      ),
    );
  }
  return id;
}

function resolveSubcategory(
  context: IResolveContext,
  categoryId: string | undefined,
): string | undefined {
  const value = context.row.cells[ImportColumn.Subcategory];
  if (value === undefined) {
    return undefined;
  }
  if (categoryId === undefined) {
    // A category that was given but not found is already reported; only a blank one needs this.
    if (context.row.cells[ImportColumn.Category] === undefined) {
      context.errors.push(
        columnError(
          context.row.rowNumber,
          ImportColumn.Subcategory,
          DetailCode.Mismatch,
          'Add a category for this subcategory, or leave the subcategory blank.',
        ),
      );
    }
    return undefined;
  }
  const id = context.lookups.subcategories.get(subcategoryKey(categoryId, value));
  if (id === undefined) {
    context.errors.push(
      columnError(
        context.row.rowNumber,
        ImportColumn.Subcategory,
        DetailCode.NotFoundOrInactive,
        `"${value}" is not an active subcategory of this category.`,
      ),
    );
  }
  return id;
}

function resolveCustomer(context: IResolveContext): string | undefined {
  const value = context.row.cells[ImportColumn.Customer];
  if (value === undefined) {
    return undefined;
  }
  const key = nameKey(value);
  const matches =
    context.lookups.customers.get(key) ??
    context.lookups.customers.get(normalizePhoneToE164(value) ?? '') ??
    [];
  if (matches.length === 1) {
    return matches[0];
  }
  const message =
    matches.length === 0
      ? notFound(ImportColumn.Customer, value)
      : `More than one customer is named "${value}". Use the customer's phone number instead.`;
  const code = matches.length === 0 ? DetailCode.NotFoundOrInactive : DetailCode.Mismatch;
  context.errors.push(columnError(context.row.rowNumber, ImportColumn.Customer, code, message));
  return undefined;
}

/** Keeps only the columns that have a value, so blank cells are "not given", never "". */
const present = (entries: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(entries).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );

function parseType(
  context: IResolveContext,
  sheetType: TTransactionType | null,
): TTransactionType | null {
  const value = context.row.cells[ImportColumn.Type];
  const given = value === undefined ? null : nameKey(value);
  const fail = (code: string, message: string): null => {
    context.errors.push(columnError(context.row.rowNumber, ImportColumn.Type, code, message));
    return null;
  };
  if (given === null) {
    return (
      sheetType ??
      fail(
        DetailCode.Required,
        'Add a type column (income or expense), or name the sheet "Expenses" or "Income".',
      )
    );
  }
  if (given !== TransactionType.Income && given !== TransactionType.Expense) {
    return fail(DetailCode.InvalidFormat, 'Type must be "income" or "expense".');
  }
  if (sheetType !== null && given !== sheetType) {
    return fail(DetailCode.Mismatch, `This sheet holds ${sheetType} rows only.`);
  }
  return given;
}

interface IParsedWhen {
  /** True when the date or time was given but is not usable (already reported). */
  readonly failed: boolean;
  /** Undefined means "no date given": the transaction is stamped with the import time. */
  readonly occurredAt?: string;
}

/** Date may be `YYYY-MM-DD` or `YYYY-MM-DD HH:mm`; a separate time cell wins over the latter. */
function splitDateTime(
  dateCell: string,
  timeCell: string | undefined,
): { date: string; time: string | undefined } {
  const match = DATE_TIME_PATTERN.exec(dateCell);
  return match
    ? { date: match[1] as string, time: timeCell ?? (match[2] as string) }
    : { date: dateCell, time: timeCell };
}

function parseOccurredAt(context: IResolveContext, timeZone: string, now: Date): IParsedWhen {
  const { cells, rowNumber } = context.row;
  const dateCell = cells[ImportColumn.Date];
  const timeCell = cells[ImportColumn.Time];
  if (dateCell === undefined) {
    if (timeCell === undefined) {
      return { failed: false };
    }
    context.errors.push(
      columnError(rowNumber, ImportColumn.Time, DetailCode.Mismatch, 'A time needs a date too.'),
    );
    return { failed: true };
  }
  const { date, time } = splitDateTime(dateCell, timeCell);
  const occurredAt = resolveOccurredAt(date, time, timeZone, now);
  if (occurredAt === null) {
    context.errors.push(
      columnError(
        rowNumber,
        ImportColumn.Date,
        DetailCode.InvalidFormat,
        'Use a date as YYYY-MM-DD, optionally followed by a time as HH:mm.',
      ),
    );
    return { failed: true };
  }
  return { failed: false, occurredAt };
}

function buildCandidate(
  context: IResolveContext,
  type: TTransactionType,
  occurredAt: string | undefined,
): Record<string, unknown> {
  const { cells, rowNumber } = context.row;
  // No date means the service stamps the row with the import time.
  const when = occurredAt === undefined ? {} : { occurredAt };
  const categoryId = resolveByName(context, ImportColumn.Category, context.lookups.categories);
  const subcategoryId = resolveSubcategory(context, categoryId);
  const paymentMethodId = resolveByName(
    context,
    ImportColumn.PaymentMethod,
    context.lookups.paymentMethods,
  );
  if (cells[ImportColumn.PaymentMethod] === undefined) {
    context.errors.push(
      columnError(
        rowNumber,
        ImportColumn.PaymentMethod,
        DetailCode.Required,
        'Payment method is required.',
      ),
    );
  }
  const shared = present({
    categoryId,
    subcategoryId,
    paymentMethodId,
    remarks: cells[ImportColumn.Remarks],
  });
  if (type === TransactionType.Expense) {
    return {
      type,
      ...when,
      ...shared,
      ...present({ amount: cells[ImportColumn.Amount], payeeName: cells[ImportColumn.Payee] }),
    };
  }
  return {
    type,
    ...when,
    ...shared,
    ...present({
      itemId: resolveByName(context, ImportColumn.Item, context.lookups.items),
      customerId: resolveCustomer(context),
      quantity: cells[ImportColumn.Quantity],
      unitPrice: cells[ImportColumn.UnitPrice],
      discountAmount: cells[ImportColumn.Discount],
    }),
  };
}

function mapRow(
  row: IRawImportRow,
  lookups: IImportLookups,
  timeZone: string,
  now: Date,
  sheetType: TTransactionType | null,
): { mapped?: IMappedImportRow; errors: IImportRowError[] } {
  const context: IResolveContext = { row, lookups, errors: [] };
  const type = parseType(context, sheetType);
  const when = parseOccurredAt(context, timeZone, now);
  if (type === null || when.failed) {
    return { errors: context.errors };
  }
  const candidate = buildCandidate(context, type, when.occurredAt);
  const schema = type === TransactionType.Income ? incomeCreateSchema : expenseCreateSchema;
  const parsed = schema.safeParse(candidate);
  if (!parsed.success) {
    // A column that failed to resolve is already reported; its field is absent from the
    // candidate, so the schema's "required" for it would only repeat the same problem.
    const reported = new Set(context.errors.map(error => error.column));
    const extra = zodToDetails(parsed.error)
      .map(detail => toRowError(row.rowNumber, detail))
      .filter(error => !reported.has(error.column));
    return { errors: [...context.errors, ...extra] };
  }
  if (context.errors.length > 0) {
    return { errors: context.errors };
  }
  return { mapped: { rowNumber: row.rowNumber, type, input: parsed.data }, errors: [] };
}

/** Turns raw spreadsheet rows into validated create inputs, collecting every row's problems. */
export function mapImportRows(
  rawRows: readonly IRawImportRow[],
  lookups: IImportLookups,
  timeZone: string,
  now: Date = new Date(),
  sheetType: TTransactionType | null = null,
): IMapResult {
  const rows: IMappedImportRow[] = [];
  const errors: IImportRowError[] = [];
  for (const raw of rawRows) {
    const result = mapRow(raw, lookups, timeZone, now, sheetType);
    errors.push(...result.errors);
    if (result.mapped) {
      rows.push(result.mapped);
    }
  }
  return { rows, errors };
}
