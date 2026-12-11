#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1680e22ddc4dc9d095f68c09bf3f076fdb954809810f3f6a19aafb380aa9e085/contract';
import startContract from '../../snapshots/1680e22ddc4dc9d095f68c09bf3f076fdb954809810f3f6a19aafb380aa9e085/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/1a1892957b2b26b6fc0b19ec270d3102109a8c0f9278bc56b38e6d25874c2d3e/contract';
import endContract from '../../snapshots/1a1892957b2b26b6fc0b19ec270d3102109a8c0f9278bc56b38e6d25874c2d3e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

// Global search (SRC-01). Substring ILIKE '%q%' cannot use a B-tree, so the searchable text
// columns get GIN trigram indexes. `customers.name` already has one (idx_customers_name_trgm,
// customers module), so it is deliberately absent. The contract cannot express a GIN operator
// class, so each index is a rawSql DDL step, as in the customers module.
const TRIGRAM_INDEXES: ReadonlyArray<readonly [name: string, table: string, column: string]> = [
  ['idx_customers_phone_trgm', 'customers', 'phone'],
  ['idx_customers_email_trgm', 'customers', 'email'],
  ['idx_items_name_trgm', 'items', 'name'],
  ['idx_users_name_trgm', 'users', 'name'],
  ['idx_users_username_trgm', 'users', 'username'],
  ['idx_users_email_trgm', 'users', 'email'],
  ['idx_users_phone_trgm', 'users', 'phone'],
  ['idx_transactions_reference_no_trgm', 'transactions', 'reference_no'],
];

const createTrigramIndex = (name: string, table: string, column: string) =>
  rawSql({
    id: `index.${table}.${name}`,
    label: `Create GIN trigram index "${name}" on "${table}"`,
    operationClass: 'additive',
    target: {
      id: 'postgres',
      details: { schema: 'public', objectType: 'index', name, table },
    },
    precheck: [
      {
        description: `ensure index "${name}" does not exist`,
        sql: 'SELECT (to_regclass($1)) IS NULL AS "result"',
        params: [`"public"."${name}"`],
      },
    ],
    execute: [
      {
        description: `create index "${name}"`,
        sql: `CREATE INDEX "${name}" ON "public"."${table}" USING GIN ("${column}" gin_trgm_ops)`,
        params: [],
      },
    ],
    postcheck: [
      {
        description: `verify index "${name}" exists`,
        sql: 'SELECT (to_regclass($1)) IS NOT NULL AS "result"',
        params: [`"public"."${name}"`],
      },
    ],
  });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createExtension({ extension: 'pg_trgm' }),
      ...TRIGRAM_INDEXES.map(([name, table, column]) => createTrigramIndex(name, table, column)),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'idx_transactions_total',
        columns: ['total'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
