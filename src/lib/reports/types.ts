import type { TReportType } from './constants';

/** A table cell: money as a decimal string, counts/percentages as numbers, missing as null. */
export type TCell = string | number | null;

export interface IReportSection {
  readonly key: string;
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly TCell[])[];
  /** Present when the section cannot be produced (e.g. item cost data is not available). */
  readonly unavailable?: { readonly code: string; readonly message: string };
  /** Present when the rows are a capped subset; says how many exist. */
  readonly truncated?: { readonly shown: number; readonly total: number; readonly message: string };
}

export interface IReportDocument {
  readonly reportType: TReportType;
  readonly title: string;
  readonly business: { readonly name: string; readonly currency: string };
  readonly range: { readonly from: string; readonly to: string; readonly label: string };
  readonly compareRange: { readonly from: string; readonly to: string; readonly mode: string } | null;
  readonly granularity: string;
  readonly generatedAt: string;
  readonly generatedBy: { readonly id: string; readonly name: string };
  readonly summary: Record<string, unknown>;
  readonly sections: readonly IReportSection[];
}
