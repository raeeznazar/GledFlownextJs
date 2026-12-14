/** Column layout of the bulk-import workbooks, shared by the templates and the parser. */

import { TransactionType, type TTransactionType } from './constants';

export const ImportColumn = {
  Type: 'type',
  Date: 'date',
  Time: 'time',
  Category: 'category',
  Subcategory: 'subcategory',
  Item: 'item',
  Customer: 'customer',
  Quantity: 'quantity',
  UnitPrice: 'unit_price',
  Discount: 'discount',
  Amount: 'amount',
  Payee: 'payee',
  PaymentMethod: 'payment_method',
  Remarks: 'remarks',
} as const;
export type TImportColumn = (typeof ImportColumn)[keyof typeof ImportColumn];

/** Header order written to the template. */
export const IMPORT_COLUMNS: readonly TImportColumn[] = Object.values(ImportColumn);

/**
 * Columns every file must contain; the rest may be left out entirely. `type` is not needed when
 * the sheet is named after one (see `IMPORT_SHEET_TYPES`), and a blank date means "now".
 */
export const REQUIRED_IMPORT_COLUMNS: readonly TImportColumn[] = [ImportColumn.PaymentMethod];

/** Other header spellings (after `normalizeHeader`) that name the same column. */
export const IMPORT_HEADER_ALIASES: Readonly<Record<string, TImportColumn>> = {
  paid_to: ImportColumn.Payee,
};

/** A sheet with one of these names holds only that type, so rows need no `type` cell. */
export const IMPORT_SHEET_TYPES: Readonly<Record<string, TTransactionType>> = {
  expenses: TransactionType.Expense,
  expense: TransactionType.Expense,
  income: TransactionType.Income,
  incomes: TransactionType.Income,
};

export const ImportTemplateKind = {
  Expense: TransactionType.Expense,
  Income: TransactionType.Income,
} as const;
export type TImportTemplateKind = (typeof ImportTemplateKind)[keyof typeof ImportTemplateKind];

export interface IImportTemplateSpec {
  readonly sheetName: string;
  /** Header row exactly as the user sees it. */
  readonly headers: readonly string[];
  readonly fileName: string;
}

export const IMPORT_TEMPLATES: Readonly<Record<TImportTemplateKind, IImportTemplateSpec>> = {
  [ImportTemplateKind.Expense]: {
    sheetName: 'Expenses',
    headers: ['Date', 'Category', 'Subcategory', 'Paid To', 'Amount', 'Payment Method', 'Remarks'],
    fileName: 'expense-import-template.xlsx',
  },
  [ImportTemplateKind.Income]: {
    sheetName: 'Income',
    headers: [
      'Date',
      'Category',
      'Subcategory',
      'Item',
      'Customer',
      'Quantity',
      'Unit Price',
      'Discount',
      'Payment Method',
      'Remarks',
    ],
    fileName: 'income-import-template.xlsx',
  },
};

/** How a cell is turned into text: calendar cells arrive from Excel as dates or day fractions. */
export const CellKind = {
  Text: 'text',
  Date: 'date',
  Time: 'time',
} as const;
export type TCellKind = (typeof CellKind)[keyof typeof CellKind];

export const IMPORT_CELL_KINDS: Readonly<Record<TImportColumn, TCellKind>> = {
  [ImportColumn.Type]: CellKind.Text,
  [ImportColumn.Date]: CellKind.Date,
  [ImportColumn.Time]: CellKind.Time,
  [ImportColumn.Category]: CellKind.Text,
  [ImportColumn.Subcategory]: CellKind.Text,
  [ImportColumn.Item]: CellKind.Text,
  [ImportColumn.Customer]: CellKind.Text,
  [ImportColumn.Quantity]: CellKind.Text,
  [ImportColumn.UnitPrice]: CellKind.Text,
  [ImportColumn.Discount]: CellKind.Text,
  [ImportColumn.Amount]: CellKind.Text,
  [ImportColumn.Payee]: CellKind.Text,
  [ImportColumn.PaymentMethod]: CellKind.Text,
  [ImportColumn.Remarks]: CellKind.Text,
};

export const XLSX_EXTENSION = '.xlsx';
export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** An .xlsx file is a ZIP archive, which always starts with these bytes. */
export const ZIP_SIGNATURE: readonly number[] = [0x50, 0x4b, 0x03, 0x04];
/** Time of day used when a row has a date but no time. */
export const DEFAULT_IMPORT_TIME = '12:00';
/** Most row errors returned in one response (the full count is reported separately). */
/** Most new category / subcategory / customer names listed in a report. */
export const MAX_REPORTED_NEW_NAMES = 100;
export const MAX_REPORTED_IMPORT_ERRORS = 100;
export const MAX_AUDIT_FILE_NAME_LENGTH = 120;

export interface IRawImportRow {
  /** 1-based row number in the worksheet, as the user sees it in Excel. */
  readonly rowNumber: number;
  readonly cells: Readonly<Partial<Record<TImportColumn, string>>>;
}

export interface IParsedWorkbook {
  readonly rows: readonly IRawImportRow[];
  /** The type the sheet's name implies, or null when each row must say. */
  readonly sheetType: TTransactionType | null;
}

export interface IImportRowError {
  readonly row: number;
  readonly column: TImportColumn | null;
  readonly code: string;
  readonly message: string;
}

export interface IImportReport {
  readonly dryRun: boolean;
  readonly totalRows: number;
  readonly validRows: number;
  readonly importedRows: number;
  readonly incomeRows: number;
  readonly expenseRows: number;
  /** Categories this file creates (or, in a dry run, would create). */
  readonly newCategories: readonly string[];
  /** New subcategories as `Category › Subcategory`. */
  readonly newSubcategories: readonly string[];
  readonly newCustomers: readonly string[];
  /** Full counts: the name lists above are capped for the response size. */
  readonly newCategoryCount: number;
  readonly newSubcategoryCount: number;
  readonly newCustomerCount: number;
  readonly errorCount: number;
  /** The first `MAX_REPORTED_IMPORT_ERRORS` errors, ordered by row. */
  readonly errors: readonly IImportRowError[];
}
