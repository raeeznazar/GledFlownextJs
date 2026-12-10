import { createHash } from 'node:crypto';

import type { TOrmHost, TTx } from '../common/db-helpers';
import { readTransactionConfig } from '../common/config';
import { currentTime } from '../common/dates';
import { ApiError } from '../common/errors';

import { ErrorCode, IDEMPOTENCY_HEADER } from './constants';
import { idempotencyKeySchema } from './schemas';

export interface IIdempotencyContext {
  readonly userId: string;
  readonly key: string;
  readonly endpoint: string;
  readonly requestHash: string;
}

export interface IIdempotentResult<TData> {
  readonly replayed: boolean;
  readonly status: number;
  readonly data: TData;
}

/** Reads and validates the Idempotency-Key header (UUID v4, required). */
export function parseIdempotencyKey(header: string | null): string {
  if (!header) {
    throw new ApiError(
      400,
      ErrorCode.IdempotencyKeyRequired,
      `The ${IDEMPOTENCY_HEADER} header is required.`,
    );
  }
  const parsed = idempotencyKeySchema.safeParse(header.trim());
  if (!parsed.success) {
    throw new ApiError(
      400,
      ErrorCode.IdempotencyKeyRequired,
      `The ${IDEMPOTENCY_HEADER} header must be a UUID v4.`,
    );
  }
  return parsed.data.toLowerCase();
}

const canonicalize = (value: unknown): unknown => {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, entry]) => [name, canonicalize(entry)]),
    );
  }
  return value;
};

/** SHA-256 of the key-sorted request body, so property order never changes the hash. */
export const hashRequest = (body: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(canonicalize(body)))
    .digest('hex');

/**
 * Deletes expired keys (retention: IDEMPOTENCY_KEY_TTL_HOURS, default 7 days). Run from a
 * scheduled job (`npm run idempotency:purge`); the request path never purges.
 */
export async function purgeExpiredKeys(host: TOrmHost, now: Date = new Date()): Promise<void> {
  await host.orm.public.IdempotencyKey.where(key => key.expiresAt.lt(now)).deleteAll();
}

/**
 * Runs `work` at most once per (user, key). The key is serialised with a transaction-scoped
 * advisory lock so two concurrent submissions of the same key cannot both create. The stored
 * response is written in the caller's transaction, atomically with the create itself.
 */
export async function runIdempotent<TData>(
  tx: TTx,
  context: IIdempotencyContext,
  work: () => Promise<{ status: number; data: TData }>,
): Promise<IIdempotentResult<TData>> {
  const lockName = `${context.userId}:${context.key}`;
  await tx.query(
    tx.raw
      .sql`SELECT 1 AS locked
        FROM (SELECT pg_advisory_xact_lock(hashtext(${lockName}))) AS lock_row`
      .returnsRow({ locked: 'pg/int4@1' })
      .build(),
  );

  const now = currentTime();
  const found = await tx.orm.public.IdempotencyKey.where({
    userId: context.userId,
    key: context.key,
  }).first();
  // An expired row is no longer a replay source. Only this key's own row is removed (the
  // table-wide purge is a scheduled job), so the insert below cannot hit the primary key.
  const expired = found !== null && found.expiresAt.getTime() <= now.getTime();
  if (found && expired) {
    await tx.orm.public.IdempotencyKey.where({ userId: context.userId, key: context.key }).delete();
  }
  const existing = expired ? null : found;
  if (existing) {
    if (existing.requestHash !== context.requestHash || existing.endpoint !== context.endpoint) {
      throw new ApiError(
        409,
        ErrorCode.IdempotencyKeyReused,
        'This Idempotency-Key was already used with a different request.',
      );
    }
    return {
      replayed: true,
      status: existing.responseStatus,
      data: existing.responseBody as TData,
    };
  }

  const result = await work();
  await tx.orm.public.IdempotencyKey.create({
    key: context.key,
    userId: context.userId,
    endpoint: context.endpoint,
    requestHash: context.requestHash,
    responseStatus: result.status,
    // The stored body is the full create response, including customer name/phone. It is kept
    // on purpose so a retry replays the exact original response; it is bounded by the
    // configurable TTL and removed by the scheduled purge.
    // Stored as JSON; TData is a JSON-serialisable response body but generic, so not nameable.
    responseBody: result.data as never,
    expiresAt: new Date(now.getTime() + readTransactionConfig().idempotencyTtlMs),
  });
  return { replayed: false, status: result.status, data: result.data };
}
