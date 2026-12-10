import type { TTx } from '../common/db-helpers';

import { ReferencePrefix, type TTransactionType } from './constants';

const SEQUENCE_WIDTH = 6;

/** INC-2026-000142 style reference. */
export const formatReferenceNo = (type: TTransactionType, year: number, sequence: number): string =>
  `${ReferencePrefix[type]}-${year}-${String(sequence).padStart(SEQUENCE_WIDTH, '0')}`;

/**
 * Gap-free yearly sequence per transaction type. The upsert takes the counter row's lock
 * (INSERT .. ON CONFLICT DO UPDATE), so concurrent creators queue on it and the increment is
 * rolled back together with the surrounding transaction if the create fails.
 */
export async function nextReferenceNo(
  tx: TTx,
  type: TTransactionType,
  year: number,
): Promise<string> {
  const rows = await tx.query(
    tx.raw.sql`
      INSERT INTO reference_counters (type, year, last_value)
      VALUES (${type}, ${year}, 1)
      ON CONFLICT (type, year)
      DO UPDATE SET last_value = reference_counters.last_value + 1
      RETURNING last_value`
      .returnsRow({ last_value: 'pg/int8number@1' })
      .build(),
  );
  const [row] = rows;
  if (!row) {
    throw new Error('Reference counter did not return a value.');
  }
  return formatReferenceNo(type, year, Number(row.last_value));
}
