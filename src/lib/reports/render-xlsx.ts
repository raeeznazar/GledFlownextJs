import ExcelJS from 'exceljs';

import { SUMMARY_COLUMNS, summaryRows } from './summary-rows';
import type { IReportDocument, TCell } from './types';

const NUMERIC = /^-?\d+(\.\d+)?$/;
const FORBIDDEN_SHEET_CHARS = /[\\/*?:[\]]/g;
const MAX_SHEET_NAME = 31;

/** Numeric strings become real numbers (2-decimal format keeps money readable); text stays text. */
function toCell(value: TCell): ExcelJS.CellValue {
  if (value === null) return null;
  if (typeof value === 'number') return value;
  return NUMERIC.test(value) ? Number(value) : value;
}

const isMoneyString = (value: TCell): boolean =>
  typeof value === 'string' && /^-?\d+\.\d{2}$/.test(value);

function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(FORBIDDEN_SHEET_CHARS, ' ').trim().slice(0, MAX_SHEET_NAME) || 'Sheet';
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) {
    name = `${base.slice(0, MAX_SHEET_NAME - 3)} ${n}`;
  }
  used.add(name.toLowerCase());
  return name;
}

function addSheet(
  workbook: ExcelJS.Workbook,
  used: Set<string>,
  report: IReportDocument,
  title: string,
  columns: readonly string[],
  rows: readonly (readonly TCell[])[],
  note?: string,
): void {
  const sheet = workbook.addWorksheet(sheetName(title, used));
  sheet.addRow([report.business.name]).font = { bold: true, size: 13 };
  sheet.addRow([`${report.title}: ${title}`]).font = { bold: true };
  sheet.addRow([
    `Period ${report.range.from} to ${report.range.to} · Currency ${report.business.currency}`,
  ]);
  sheet.addRow([]);
  sheet.addRow([...columns]).font = { bold: true };
  if (note) sheet.addRow([note]);
  for (const row of rows) {
    const added = sheet.addRow(row.map(toCell));
    row.forEach((value, index) => {
      if (isMoneyString(value)) added.getCell(index + 1).numFmt = '#,##0.00';
    });
  }
  sheet.columns.forEach(column => {
    column.width = 22;
  });
}

/** One worksheet for the summary plus one per report section. */
export async function renderXlsx(report: IReportDocument): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = report.business.name;
  const used = new Set<string>();
  addSheet(workbook, used, report, 'Summary', SUMMARY_COLUMNS, summaryRows(report.summary));
  for (const section of report.sections) {
    addSheet(
      workbook,
      used,
      report,
      section.title,
      section.columns,
      section.rows,
      section.unavailable?.message ?? section.truncated?.message,
    );
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
