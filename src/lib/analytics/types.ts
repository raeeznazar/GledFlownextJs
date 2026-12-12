import type { IMetric } from '../dashboard/metrics';

import type { TCompareBy, TGranularity, TSummaryMetric, TTrendMetric } from './constants';
import type { INumberMetric } from './metrics';

/** Wire shapes returned by the analytics services (ANL-01..ANL-04); reports consume them typed. */

export interface IRangeJson {
  readonly from: string;
  readonly to: string;
  readonly label: string;
}

export interface ICompareRangeJson {
  readonly from: string;
  readonly to: string;
  readonly mode: TCompareBy;
}

export type TSummaryMetricValue = IMetric | INumberMetric<number | null>;

export interface ISummaryResult {
  readonly range: IRangeJson;
  readonly compareRange: ICompareRangeJson | null;
  readonly metrics: Partial<Record<TSummaryMetric, TSummaryMetricValue>>;
  /** Absent when the request did not ask for expenses. */
  readonly largestExpense?: {
    readonly amount: string;
    readonly category: { readonly id: string; readonly name: string | null } | null;
    readonly occurredOn: string;
  } | null;
  /** Present only when every waterfall metric was requested. */
  readonly waterfall?: ReadonlyArray<{ readonly step: string; readonly value: string }>;
}

export type TTrendBucketJson = { start: string; label: string } & Partial<
  Record<TTrendMetric, string>
>;

export interface ITrendsResult {
  readonly granularity: TGranularity;
  readonly buckets: TTrendBucketJson[];
  readonly compareBuckets?: TTrendBucketJson[];
}

export interface IBreakdownRowJson {
  readonly key: string | null;
  readonly label: string;
  readonly value: string;
  readonly count: number;
  readonly sharePct: number | null;
  readonly previous: string | null;
  readonly changePct: number | null;
}

export interface IBreakdownJson {
  readonly type: string;
  readonly dimension: string;
  readonly total: string;
  readonly rows: IBreakdownRowJson[];
  readonly otherValue: string;
}
