#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/b0ae0ba5831aae2d8be0d4bb1d12213e371a611dff1e00c3cbe6be043992b4dd/contract';
import endContract from '../../snapshots/b0ae0ba5831aae2d8be0d4bb1d12213e371a611dff1e00c3cbe6be043992b4dd/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d89cc69ab6633d0bef4ce4afbda2d11a1e90c4b3cc8e444b07162b05481f6b4c/contract';
import startContract from '../../snapshots/d89cc69ab6633d0bef4ce4afbda2d11a1e90c4b3cc8e444b07162b05481f6b4c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql, sql } from '@prisma/orm-postgres/migration';

// DECISION: names were unique per kind and are now unique overall. A name that exists under both
// kinds would break the new unique index, so the later one (by creation) gets a "(<kind>)" suffix
// BEFORE the kind column is dropped. Names stay within varchar(60).
const DEDUPE_NAMES_SQL = `
UPDATE "public"."categories" AS c
SET "name" = left(c."name", 60 - length(c."kind") - 3) || ' (' || c."kind" || ')'
FROM (
  SELECT id, row_number() OVER (PARTITION BY lower(name) ORDER BY created_at, id) AS rn
  FROM "public"."categories"
) d
WHERE c.id = d.id AND d.rn > 1
`;

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'data.dedupe-categories-name',
        label: 'Suffix category names that exist under both kinds, before names become unique',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [{ description: 'rename later duplicates by name', sql: DEDUPE_NAMES_SQL }],
        postcheck: [],
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'categories',
        constraint: 'categories_kind_check_b41c5ee8',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'categories',
        index: 'categories_kind_name_lower_unique_db7d4847',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'categories',
        index: 'categories_kind_status_sort_order_idx_70aac699',
      }),
      this.dropColumn({ schema: 'public', table: 'categories', column: 'kind' }),
      this.createIndex({
        schema: 'public',
        table: 'categories',
        index: 'categories_name_lower_unique_e40b0be1',
        expression: sql`lower(name)`,
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'categories',
        index: 'categories_status_sort_order_idx_1021e84e',
        columns: ['status', 'sort_order'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
