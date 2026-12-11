import type { TCell } from './types';

export const SUMMARY_COLUMNS = ['Metric', 'Value', 'Previous', 'Change %'] as const;

const humanise = (key: string): string => {
  const spaced = key.replace(/([A-Z])/g, ' $1').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const cell = (value: unknown): TCell =>
  typeof value === 'string' || typeof value === 'number' ? value : value === true ? 'Yes' : value === false ? 'No' : null;

/** Flattens a report summary (metric objects, plain values, largestExpense) into table rows. */
export function summaryRows(summary: Record<string, unknown>): TCell[][] {
  return Object.entries(summary).map(([key, value]): TCell[] => {
    if (isRecord(value) && 'value' in value) {
      return [humanise(key), cell(value['value']), cell(value['previous']), cell(value['changePct'])];
    }
    if (isRecord(value) && 'amount' in value) {
      const where = [value['category'], value['occurredOn']].filter(Boolean).join(', ');
      return [humanise(key), `${String(value['amount'])}${where ? ` (${where})` : ''}`, null, null];
    }
    return [humanise(key), cell(value), null, null];
  });
}
