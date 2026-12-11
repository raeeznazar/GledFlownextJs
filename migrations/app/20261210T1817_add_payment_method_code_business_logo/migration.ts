#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1245704c4749493d2af1dcfa672fea5fbb784fa7367c27115bfec5388771e7a9/contract';
import startContract from '../../snapshots/1245704c4749493d2af1dcfa672fea5fbb784fa7367c27115bfec5388771e7a9/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/1680e22ddc4dc9d095f68c09bf3f076fdb954809810f3f6a19aafb380aa9e085/contract';
import endContract from '../../snapshots/1680e22ddc4dc9d095f68c09bf3f076fdb954809810f3f6a19aafb380aa9e085/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, rawSql } from '@prisma/orm-postgres/migration';

// DECISION (user-approved, 2026-12-10): the migration query builder cannot lowercase/slugify in an
// UPDATE, so this backfill is raw SQL instead of a dataTransform. Each existing row gets
// code = slug(name) (lowercase, non-alphanumerics -> "_"), de-duplicated with a "__<n>" suffix (a slug never
// contains a double underscore, so a suffixed code cannot collide with another slug).
const BACKFILL_CODE_SQL = `
UPDATE "public"."payment_methods" AS pm
SET "code" = s.base || CASE WHEN s.rn = 1 THEN '' ELSE '__' || s.rn::text END
FROM (
  SELECT id, base, row_number() OVER (PARTITION BY base ORDER BY created_at, id) AS rn
  FROM (
    SELECT id, created_at,
           left(COALESCE(NULLIF(btrim(regexp_replace(lower(name), '[^a-z0-9]+', '_', 'g'), '_'), ''), 'method'), 40) AS base
    FROM "public"."payment_methods"
    WHERE "code" IS NULL
  ) b
) s
WHERE pm.id = s.id
`;

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'business_settings',
        column: col('logo_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'payment_methods',
        column: col('description', 'character varying(255)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 255 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'payment_methods',
        column: col('code', 'character varying(50)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 50 } },
        }),
      }),
      rawSql({
        id: 'data.backfill-payment_methods-code',
        label: 'Backfill payment_methods.code from name before NOT NULL',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [{ description: 'derive code from name for rows without one', sql: BACKFILL_CODE_SQL }],
        postcheck: [],
      }),
      this.setNotNull({ schema: 'public', table: 'payment_methods', column: 'code' }),
      this.addUnique({
        schema: 'public',
        table: 'payment_methods',
        constraint: 'payment_methods_code_key',
        columns: ['code'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
