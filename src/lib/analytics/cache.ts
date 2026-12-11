import { cachedSummary } from '../dashboard/summary-cache';

/**
 * Analytics responses share the dashboard's process-local store, so the single "data version"
 * bump on every transaction write (`invalidateDashboardSummaries`) also drops them. Keys carry the
 * business timezone and every resolved query value; no business id (one database per business).
 */
export const cachedAnalytics = <TValue>(
  endpoint: string,
  keyParts: readonly (string | number | null | undefined)[],
  ttlMs: number,
  compute: () => Promise<TValue>,
): Promise<TValue> =>
  cachedSummary(`analytics:${endpoint}|${keyParts.map(part => part ?? '-').join('|')}`, compute, ttlMs);
