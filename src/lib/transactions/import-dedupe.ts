import { createHash } from 'node:crypto';

import { and } from '@prisma/orm-postgres/orm-client';

import { readTransactionConfig } from '../common/config';
import { currentTime } from '../common/dates';
import type { TOrmHost, TTx } from '../common/db-helpers';
import { ApiError } from '../common/errors';

import { ErrorCode, TransactionStatus } from './constants';
import { hashRequest } from './idempotency.service';
import type { IRawImportRow } from './import-columns';

/**
 * The same file imported twice would duplicate every transaction in it. An Idempotency-Key does
 * not prevent that (a second tab, or picking the file again, brings a fresh key), so each
 * imported file leaves a claim: a row in `idempotency_keys` whose key is derived from the file's
 * CONTENT and whose body lists the reference numbers it created.
 *
 * A claim only blocks while it is TRUE: once none of those transactions is left (they were
 * deleted or cancelled), the data is gone and the file may be imported again. The claim also
 * expires with the idempotency TTL (IDEMPOTENCY_KEY_TTL_HOURS).
 */
const CLAIM_ENDPOINT = 'IMPORT FILE';
const CLAIM_STATUS = 201;
/** Statuses that still count as imported data; a cancelled row no longer does. */
const COUNTING_STATUSES: readonly string[] = [
  TransactionStatus.Completed,
  TransactionStatus.PartiallyRefunded,
  TransactionStatus.Refunded,
];

const duplicateImport = (): ApiError =>
  new ApiError(
    409,
    ErrorCode.ImportDuplicate,
    'This file was already imported and its transactions still exist. ' +
      'Delete or cancel them first, or change the file, to import it again.',
  );

/**
 * A hash of what the file says, not of its bytes: saving the workbook again in Excel rewrites
 * its metadata but not its rows, and must still count as the same file.
 */
export const contentHashOf = (rows: readonly IRawImportRow[], sheetType: string | null): string =>
  hashRequest({ sheetType, rows: rows.map(row => row.cells) });

/** A UUID-shaped key (the column is a uuid) taken from the first 128 bits of the hash. */
export const claimKeyOf = (contentHash: string): string =>
  [
    contentHash.slice(0, 8),
    contentHash.slice(8, 12),
    contentHash.slice(12, 16),
    contentHash.slice(16, 20),
    contentHash.slice(20, 32),
  ].join('-');

/** The reference numbers a claim recorded; anything else in the stored JSON is ignored. */
const referenceNosOf = (body: unknown): string[] => {
  const list = (body as { referenceNos?: unknown } | null)?.referenceNos;
  return Array.isArray(list)
    ? list.filter((value): value is string => typeof value === 'string')
    : [];
};

const stillExists = async (host: TOrmHost, referenceNos: readonly string[]): Promise<boolean> => {
  if (referenceNos.length === 0) {
    return false;
  }
  const found = await host.orm.public.Transaction.where(row =>
    and(
      row.referenceNo.in([...referenceNos]),
      // The column's literal-union type is wider than this string list, hence the cast.
      row.status.in([...COUNTING_STATUSES] as never),
    ),
  )
    .select('id')
    .first();
  return found !== null;
};

/** True while the claim is unexpired AND at least one transaction it created is still there. */
async function isClaimLive(host: TOrmHost, key: string, now: Date): Promise<boolean> {
  const claim = await host.orm.public.IdempotencyKey.where({ key, endpoint: CLAIM_ENDPOINT })
    .select('expiresAt', 'responseBody')
    .first();
  if (claim === null || claim.expiresAt.getTime() <= now.getTime()) {
    return false;
  }
  return stillExists(host, referenceNosOf(claim.responseBody));
}

/** Read-only check for a dry run: is this content already imported? Takes no lock. */
export async function assertNotAlreadyImported(host: TOrmHost, contentHash: string): Promise<void> {
  if (await isClaimLive(host, claimKeyOf(contentHash), currentTime())) {
    throw duplicateImport();
  }
}

/**
 * First step of a real import, inside its transaction. The advisory lock is on the content, not
 * on the user, so two uploads of the same file queue here whoever sends them: the second one
 * resumes only after the first commits (then finds the claim and is refused) or rolls back
 * (then imports normally).
 */
export async function lockFileImport(tx: TTx, contentHash: string): Promise<void> {
  const key = claimKeyOf(contentHash);
  await tx.query(
    tx.raw.sql`SELECT 1 AS locked
        FROM (SELECT pg_advisory_xact_lock(hashtext(${`import-file:${key}`}))) AS lock_row`
      .returnsRow({ locked: 'pg/int4@1' })
      .build(),
  );
  if (await isClaimLive(tx, key, currentTime())) {
    throw duplicateImport();
  }
}

/**
 * Last step: records which transactions this file created. It commits and rolls back with them.
 * An old claim (expired, or whose transactions are gone) is replaced.
 */
export async function recordFileImport(
  tx: TTx,
  userId: string,
  contentHash: string,
  referenceNos: readonly string[],
): Promise<void> {
  const key = claimKeyOf(contentHash);
  await tx.orm.public.IdempotencyKey.where({ key, endpoint: CLAIM_ENDPOINT }).deleteAll();
  await tx.orm.public.IdempotencyKey.create({
    key,
    userId,
    endpoint: CLAIM_ENDPOINT,
    requestHash: createHash('sha256').update(contentHash).digest('hex'),
    responseStatus: CLAIM_STATUS,
    // Stored as JSON; the shape is `{ referenceNos }` (read back by `referenceNosOf`).
    responseBody: { referenceNos } as never,
    expiresAt: new Date(currentTime().getTime() + readTransactionConfig().idempotencyTtlMs),
  });
}
