import { csvEscape, safeCell } from '../transactions/export.service';

import { SUMMARY_COLUMNS, summaryRows } from './summary-rows';
import type { IReportDocument, TCell } from './types';

const NUMERIC = /^-?\d+(\.\d+)?$/;

/** Text cells get the spreadsheet formula guard; numbers (including negative amounts) do not. */
function toText(value: TCell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  return NUMERIC.test(value) ? value : safeCell(value);
}

const line = (cells: readonly TCell[]): string => `${cells.map(c => csvEscape(toText(c))).join(',')}\r\n`;

/** One CSV file: a metadata block, the summary, then every section under its own heading. */
export function renderCsv(report: IReportDocument): string {
  const out: string[] = ['﻿'];
  out.push(line([report.title]));
  out.push(line(['Business', report.business.name]));
  out.push(line(['Currency', report.business.currency]));
  out.push(line(['Period', `${report.range.from} to ${report.range.to}`]));
  if (report.compareRange) {
    out.push(line(['Compared with', `${report.compareRange.from} to ${report.compareRange.to}`]));
  }
  out.push(line(['Generated at', report.generatedAt]));
  out.push('\r\n', line(['Summary']), line([...SUMMARY_COLUMNS]));
  for (const row of summaryRows(report.summary)) out.push(line(row));
  for (const section of report.sections) {
    out.push('\r\n', line([section.title]), line([...section.columns]));
    if (section.unavailable) {
      out.push(line([section.unavailable.message]));
    }
    for (const row of section.rows) out.push(line(row));
    if (section.truncated) {
      out.push(line([section.truncated.message]));
    }
  }
  return out.join('');
}
