import ExcelJS from 'exceljs';

import { logger } from '@/lib/logger';

import { readTransactionConfig } from '../common/config';
import { ApiError, badRequest } from '../common/errors';

import { ErrorCode, type TTransactionType } from './constants';
import {
  CellKind,
  IMPORT_CELL_KINDS,
  IMPORT_COLUMNS,
  IMPORT_HEADER_ALIASES,
  IMPORT_SHEET_TYPES,
  REQUIRED_IMPORT_COLUMNS,
  XLSX_EXTENSION,
  ZIP_SIGNATURE,
  type IParsedWorkbook,
  type IRawImportRow,
  type TCellKind,
  type TImportColumn,
} from './import-columns';
import { assertUncompressedSize } from './import-zip';

const HEADER_ROW = 1;
const MS_PER_DAY = 86_400_000;
const MINUTES_PER_DAY = 1440;
const MINUTES_PER_HOUR = 60;
/** Excel's day 0, so a serial number maps to `EXCEL_EPOCH_MS + serial * MS_PER_DAY`. */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

const pad = (value: number): string => String(value).padStart(2, '0');

const invalidFile = (message: string): ApiError =>
  new ApiError(422, ErrorCode.ImportFileInvalid, message);

/** Checks name, size and magic bytes before any parsing happens. */
export function assertImportFile(name: string, bytes: Uint8Array): void {
  if (!name.toLowerCase().endsWith(XLSX_EXTENSION)) {
    throw invalidFile(`Upload an Excel ${XLSX_EXTENSION} file.`);
  }
  if (bytes.byteLength === 0) {
    throw invalidFile('The file is empty.');
  }
  const { importMaxFileBytes, importMaxUncompressedBytes } = readTransactionConfig();
  if (bytes.byteLength > importMaxFileBytes) {
    throw invalidFile('The file is too large.');
  }
  if (!ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw invalidFile(`The file is not a valid Excel ${XLSX_EXTENSION} workbook.`);
  }
  assertUncompressedSize(bytes, importMaxUncompressedBytes);
}

const dateOnly = (instant: Date): string =>
  `${instant.getUTCFullYear()}-${pad(instant.getUTCMonth() + 1)}-${pad(instant.getUTCDate())}`;

const clockOf = (minutesOfDay: number): string => {
  const total = Math.round(minutesOfDay) % MINUTES_PER_DAY;
  return `${pad(Math.floor(total / MINUTES_PER_HOUR))}:${pad(total % MINUTES_PER_HOUR)}`;
};

/** Reduces every ExcelJS cell shape (formula, rich text, link, error) to its plain value. */
function unwrap(value: ExcelJS.CellValue): string | number | boolean | Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date || typeof value !== 'object') {
    return value;
  }
  if ('result' in value) {
    // A formula's cached result is typed as a wider union than CellValue; it is the same set.
    return unwrap(value.result as ExcelJS.CellValue);
  }
  if ('richText' in value) {
    return value.richText.map(part => part.text).join('');
  }
  if ('text' in value) {
    return String(value.text);
  }
  return null;
}

/** A date cell that also carries a time becomes `YYYY-MM-DD HH:mm`; a plain date stays a date. */
const dateWithOptionalTime = (day: string, minutesOfDay: number): string =>
  minutesOfDay > 0 ? `${day} ${clockOf(minutesOfDay)}` : day;

/** Calendar cells come from Excel as a date, a serial number or text; time is read in UTC. */
function calendarText(raw: string | number | boolean | Date, kind: TCellKind): string {
  if (raw instanceof Date) {
    const minutes = raw.getUTCHours() * MINUTES_PER_HOUR + raw.getUTCMinutes();
    return kind === CellKind.Date ? dateWithOptionalTime(dateOnly(raw), minutes) : clockOf(minutes);
  }
  if (typeof raw === 'number') {
    const minutes = Math.round((raw % 1) * MINUTES_PER_DAY);
    const day = dateOnly(new Date(EXCEL_EPOCH_MS + Math.floor(raw) * MS_PER_DAY));
    return kind === CellKind.Date ? dateWithOptionalTime(day, minutes) : clockOf(minutes);
  }
  return String(raw).trim();
}

export function cellText(value: ExcelJS.CellValue, kind: TCellKind): string {
  const raw = unwrap(value);
  if (raw === null) {
    return '';
  }
  if (kind !== CellKind.Text) {
    return calendarText(raw, kind);
  }
  return raw instanceof Date ? dateOnly(raw) : String(raw).trim();
}

/** `Unit Price`, `unit-price` and `UNIT_PRICE` all name the same column. */
export const normalizeHeader = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

function mapHeaders(sheet: ExcelJS.Worksheet): Map<number, TImportColumn> {
  const known = new Set<string>(IMPORT_COLUMNS);
  const columns = new Map<number, TImportColumn>();
  sheet.getRow(HEADER_ROW).eachCell((cell, columnNumber) => {
    const header = normalizeHeader(cellText(cell.value, CellKind.Text));
    const column = IMPORT_HEADER_ALIASES[header];
    if (column) {
      columns.set(columnNumber, column);
    } else if (known.has(header)) {
      // `known` was built from IMPORT_COLUMNS, so a hit is always a TImportColumn.
      columns.set(columnNumber, header as TImportColumn);
    }
  });
  const present = new Set(columns.values());
  const missing = REQUIRED_IMPORT_COLUMNS.filter(column => !present.has(column));
  if (missing.length > 0) {
    throw invalidFile(
      `Missing required column(s): ${missing.join(', ')}. Use one of the templates.`,
    );
  }
  return columns;
}

function readRow(
  sheet: ExcelJS.Worksheet,
  rowNumber: number,
  columns: ReadonlyMap<number, TImportColumn>,
): IRawImportRow | null {
  const row = sheet.getRow(rowNumber);
  const cells: Partial<Record<TImportColumn, string>> = {};
  let hasContent = false;
  for (const [columnNumber, column] of columns) {
    const text = cellText(row.getCell(columnNumber).value, IMPORT_CELL_KINDS[column]);
    if (text !== '') {
      cells[column] = text;
      hasContent = true;
    }
  }
  return hasContent ? { rowNumber, cells } : null;
}

const sheetTypeOf = (name: string): TTransactionType | null =>
  IMPORT_SHEET_TYPES[name.trim().toLowerCase()] ?? null;

/**
 * Reads the data rows of the first sheet, skipping blanks. A sheet named "Expenses" or "Income"
 * fixes the type of every row; any other name leaves it to each row's `type` cell.
 */
export async function parseImportWorkbook(bytes: Uint8Array): Promise<IParsedWorkbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    // ExcelJS declares its own `Buffer` interface that Node's Buffer satisfies at runtime but
    // not structurally, hence the double cast.
    await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  } catch (error) {
    // The parser's own message can name internals, so only the log keeps it.
    logger.warn('Import workbook could not be parsed', { reason: String(error) });
    throw invalidFile('The workbook could not be read. Check that it is a valid .xlsx file.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw invalidFile('The workbook has no sheets.');
  }
  const columns = mapHeaders(sheet);
  const maxRows = readTransactionConfig().importMaxRows;
  const rows: IRawImportRow[] = [];
  for (let rowNumber = HEADER_ROW + 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const parsed = readRow(sheet, rowNumber, columns);
    if (!parsed) {
      continue;
    }
    if (rows.length >= maxRows) {
      throw new ApiError(
        422,
        ErrorCode.ImportTooManyRows,
        `A file can contain at most ${maxRows} rows. Split it and upload in parts.`,
      );
    }
    rows.push(parsed);
  }
  if (rows.length === 0) {
    throw badRequest('The file has no data rows.');
  }
  return { rows, sheetType: sheetTypeOf(sheet.name) };
}
