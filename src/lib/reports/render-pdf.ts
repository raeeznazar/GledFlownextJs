import { SUMMARY_COLUMNS, summaryRows } from './summary-rows';
import type { IReportDocument, TCell } from './types';

/*
 * Minimal dependency-free PDF writer: A4 portrait, the built-in Helvetica fonts (so only
 * WinAnsi/Latin-1 text is drawable; anything else prints as "?"), tables with a repeated header
 * row, automatic page breaks and a "Page n of N" footer.
 */

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const ROW_H = 14;
const FONT = 9;
const CHAR_W = FONT * 0.5; // coarse Helvetica average; good enough for truncation/alignment

const NUMERIC = /^-?\d+(\.\d+)?$/;

const latin1 = (text: string): string => text.replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const escapePdf = (text: string): string => latin1(text).replace(/[\\()]/g, ch => `\\${ch}`);

interface IPageBuilder {
  pages: string[][];
  y: number;
}

function text(b: IPageBuilder, value: string, x: number, size: number, bold = false): void {
  const page = b.pages[b.pages.length - 1] as string[];
  page.push(
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${b.y.toFixed(1)} Td (${escapePdf(value)}) Tj ET`,
  );
}

function newPage(b: IPageBuilder): void {
  b.pages.push([]);
  b.y = PAGE_H - MARGIN;
}

function ensure(b: IPageBuilder, height: number): boolean {
  if (b.y - height < MARGIN + 20) {
    newPage(b);
    return true;
  }
  return false;
}

const fit = (value: string, width: number): string => {
  const max = Math.max(1, Math.floor(width / CHAR_W) - 1);
  return value.length > max ? `${value.slice(0, Math.max(1, max - 1))}~` : value;
};

function table(
  b: IPageBuilder,
  columns: readonly string[],
  rows: readonly (readonly TCell[])[],
): void {
  const width = CONTENT_W / columns.length;
  const header = (): void => {
    columns.forEach((name, i) => text(b, fit(name, width), MARGIN + i * width, FONT, true));
    b.y -= ROW_H;
  };
  ensure(b, ROW_H * 2);
  header();
  for (const row of rows) {
    if (ensure(b, ROW_H)) header();
    row.forEach((value, i) => {
      const shown = fit(value === null ? '-' : String(value), width);
      const numeric =
        typeof value === 'number' || (typeof value === 'string' && NUMERIC.test(value));
      const x =
        numeric && i > 0
          ? MARGIN + (i + 1) * width - shown.length * CHAR_W - 6
          : MARGIN + i * width;
      text(b, shown, x, FONT);
    });
    b.y -= ROW_H;
  }
  b.y -= ROW_H / 2;
}

function heading(b: IPageBuilder, value: string): void {
  ensure(b, ROW_H * 4);
  text(b, value, MARGIN, 12, true);
  b.y -= ROW_H * 1.4;
}

/** Assembles the PDF object graph with a correct xref table. */
function assemble(pages: readonly string[][]): Uint8Array {
  const total = pages.length;
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${total} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((ops, i) => {
    const footer = `BT /F1 8 Tf ${MARGIN} ${MARGIN - 14} Td (Page ${i + 1} of ${total}) Tj ET`;
    const stream = [...ops, footer].join('\n');
    const pageId = 5 + i * 2;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] =
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

export function renderPdf(report: IReportDocument): Uint8Array {
  const b: IPageBuilder = { pages: [[]], y: PAGE_H - MARGIN };
  text(b, report.business.name, MARGIN, 11, true);
  b.y -= ROW_H * 1.6;
  text(b, report.title, MARGIN, 18, true);
  b.y -= ROW_H * 1.5;
  text(
    b,
    `Period: ${report.range.from} to ${report.range.to} (${report.range.label})`,
    MARGIN,
    FONT,
  );
  b.y -= ROW_H;
  if (report.compareRange) {
    text(
      b,
      `Compared with: ${report.compareRange.from} to ${report.compareRange.to}`,
      MARGIN,
      FONT,
    );
    b.y -= ROW_H;
  }
  text(
    b,
    `Currency: ${report.business.currency}   Generated: ${report.generatedAt} by ${report.generatedBy.name}`,
    MARGIN,
    FONT,
  );
  b.y -= ROW_H * 2;

  heading(b, 'Summary');
  table(b, SUMMARY_COLUMNS, summaryRows(report.summary));
  for (const section of report.sections) {
    heading(b, section.title);
    const notice = section.unavailable?.message ?? section.truncated?.message;
    if (notice) {
      text(b, fit(notice, CONTENT_W * 1.9), MARGIN, FONT);
      b.y -= ROW_H;
    }
    table(b, section.columns, section.rows);
  }
  return assemble(b.pages);
}
