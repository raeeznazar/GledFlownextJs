import { SUMMARY_CACHE_MAX_ENTRIES, SUMMARY_CACHE_TTL_MS } from './constants';

interface IEntry {
  readonly value: unknown;
  readonly expiresAt: number;
}

/*
 * Per-process cache. Each server instance (or serverless isolate) has its own copy, so:
 *  - invalidateDashboardSummaries() only clears the instance that handled the write; other
 *    instances serve their entries until SUMMARY_CACHE_TTL_MS expires;
 *  - in-flight de-duplication only merges requests that reach the same process.
 * A shared cache (e.g. Redis) would lift both limits and is deliberately out of scope.
 */

// Insertion order = recency order (a hit re-inserts the key), so the first key is the LRU one.
const entries = new Map<string, IEntry>();
// Concurrent identical requests share one computation.
const inFlight = new Map<string, Promise<unknown>>();
// Bumped on every transaction write: a computation that started before the write is not stored.
let generation = 0;

export interface ICacheKeyParts {
  readonly userId: string;
  readonly date: string;
  readonly compare: string;
  readonly scope: string;
  readonly financials: boolean;
  readonly timeZone: string;
}

/**
 * The key carries the caller (recordedByMeCount and own scope are per user), the permission-shaped
 * view (scope + whether financials are included), the query and the business timezone (day
 * windows depend on it). An entry built for an admin can therefore never be served to a staff
 * user. No business id: one database per business.
 */
export const summaryCacheKey = (parts: ICacheKeyParts): string =>
  [
    parts.userId,
    parts.date,
    parts.compare,
    parts.scope,
    parts.financials ? 'fin' : 'nofin',
    parts.timeZone,
  ].join('|');

function store(key: string, value: unknown, ttlMs: number): void {
  entries.delete(key);
  entries.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (entries.size > SUMMARY_CACHE_MAX_ENTRIES) {
    const oldest = entries.keys().next();
    if (oldest.done) {
      break;
    }
    entries.delete(oldest.value);
  }
}

export function cachedSummary<TValue>(
  key: string,
  compute: () => Promise<TValue>,
  ttlMs: number = SUMMARY_CACHE_TTL_MS,
): Promise<TValue> {
  const hit = entries.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    // Refresh recency.
    entries.delete(key);
    entries.set(key, hit);
    return Promise.resolve(hit.value as TValue);
  }
  if (hit) {
    entries.delete(key);
  }
  const pending = inFlight.get(key);
  if (pending) {
    return pending as Promise<TValue>;
  }
  const startedAt = generation;
  const run: Promise<TValue> = new Promise<TValue>(resolve => resolve(compute()))
    .then(value => {
      if (startedAt === generation) {
        store(key, value, ttlMs);
      }
      return value;
    })
    .finally(() => {
      // After an invalidation a newer computation may own this key.
      if (inFlight.get(key) === run) {
        inFlight.delete(key);
      }
    });
  inFlight.set(key, run);
  return run;
}

/**
 * Call after any committed transaction write: create, edit, cancel, refund. This is the single
 * "data version" bump: it also drops every analytics entry (they share this store).
 */
export function invalidateDashboardSummaries(): void {
  generation += 1;
  entries.clear();
  inFlight.clear();
}

/**
 * Wraps a committed write so that, once it succeeds, cached summaries and analytics are dropped.
 * Use it for edits that change what cached responses display (names, currency, timezone).
 */
export const invalidatingSummaries =
  <TArgs extends unknown[], TResult>(
    write: (...args: TArgs) => Promise<TResult>,
  ): ((...args: TArgs) => Promise<TResult>) =>
  async (...args: TArgs): Promise<TResult> => {
    const result = await write(...args);
    invalidateDashboardSummaries();
    return result;
  };

/** Test hook: current number of cached entries. */
export const summaryCacheSize = (): number => entries.size;
