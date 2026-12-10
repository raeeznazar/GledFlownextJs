#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/ca625c5cbff1bda379bfd96a214292e533057a9fe7da72a2a24a7f53106f17d7/contract';
import endContract from '../../snapshots/ca625c5cbff1bda379bfd96a214292e533057a9fe7da72a2a24a7f53106f17d7/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d4729d67618e274da0e7762290f0527cf1f4d41f7a065b52d81175c98953a8f3/contract';
import startContract from '../../snapshots/d4729d67618e274da0e7762290f0527cf1f4d41f7a065b52d81175c98953a8f3/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'customers',
        column: col('created_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'customers',
        column: col('updated_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      // Trigram search on customer names (spec section 18). No operation factory expresses a
      // GIN index with an operator class, so this one DDL step is raw SQL (requested explicitly).
      this.createExtension({ extension: 'pg_trgm' }),
      rawSql({
        id: 'index.customers.idx_customers_name_trgm',
        label: 'Create GIN trigram index "idx_customers_name_trgm" on "customers"',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: { schema: 'public', objectType: 'index', name: 'idx_customers_name_trgm', table: 'customers' },
        },
        precheck: [
          {
            description: 'ensure index "idx_customers_name_trgm" does not exist',
            sql: 'SELECT (to_regclass($1)) IS NULL AS "result"',
            params: ['"public"."idx_customers_name_trgm"'],
          },
        ],
        execute: [
          {
            description: 'create index "idx_customers_name_trgm"',
            sql: 'CREATE INDEX "idx_customers_name_trgm" ON "public"."customers" USING GIN ("name" gin_trgm_ops)',
            params: [],
          },
        ],
        postcheck: [
          {
            description: 'verify index "idx_customers_name_trgm" exists',
            sql: 'SELECT (to_regclass($1)) IS NOT NULL AS "result"',
            params: ['"public"."idx_customers_name_trgm"'],
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
