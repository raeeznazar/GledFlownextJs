/**
 * Deletes the rows the integration tests leave behind in a `*_test` database. The schema, roles,
 * permissions and fixture seeds are untouched, and nothing is dropped or reset:
 *   npm run test:db:clean            # delete
 *   npm run test:db:clean -- --dry-run   # only report counts
 *
 * Test rows are recognised by the random 6-hex tag the suites append to names
 * (`Printing 1a2b3c`, per-test roles) and to user emails (`staff-ab12cd-1a2b3c@example.test`). Fixture users
 * (`txn.*`, `dsh.*`) and seeded data never match.
 */
import 'dotenv/config';

import { Pool, type PoolClient } from 'pg';

import { isSafeTestDatabaseUrl } from '@/lib/common/test-db-guard';
import { logger } from '@/lib/logger';

const TAGGED_NAME = ' [0-9a-f]{6}$';
const TEST_USER_EMAIL = '-[0-9a-f]{6}@example\\.test$';

interface IStep {
  readonly label: string;
  readonly sql: string;
}

/** Temp tables holding the ids to remove, so every later step shares one definition. */
const SELECTIONS: readonly string[] = [
  `CREATE TEMP TABLE t_users ON COMMIT DROP AS
     SELECT id FROM users WHERE email ~* '${TEST_USER_EMAIL}'`,
  `CREATE TEMP TABLE t_categories ON COMMIT DROP AS
     SELECT id FROM categories WHERE name ~ '${TAGGED_NAME}'`,
  `CREATE TEMP TABLE t_subcategories ON COMMIT DROP AS
     SELECT id FROM subcategories
     WHERE name ~ '${TAGGED_NAME}' OR category_id IN (SELECT id FROM t_categories)`,
  `CREATE TEMP TABLE t_items ON COMMIT DROP AS
     SELECT id FROM items
     WHERE name ~ '${TAGGED_NAME}' OR category_id IN (SELECT id FROM t_categories)
       OR subcategory_id IN (SELECT id FROM t_subcategories)`,
  `CREATE TEMP TABLE t_customers ON COMMIT DROP AS
     SELECT id FROM customers WHERE name ~ '${TAGGED_NAME}'`,
  `CREATE TEMP TABLE t_transactions ON COMMIT DROP AS
     SELECT id FROM transactions
     WHERE recorded_by IN (SELECT id FROM t_users)
        OR category_id IN (SELECT id FROM t_categories)
        OR subcategory_id IN (SELECT id FROM t_subcategories)
        OR item_id IN (SELECT id FROM t_items)
        OR customer_id IN (SELECT id FROM t_customers)
        OR original_transaction_id IN (
          SELECT id FROM transactions WHERE recorded_by IN (SELECT id FROM t_users))`,
];

/** Child rows first so no foreign key (all RESTRICT) blocks a delete. */
const DELETES: readonly IStep[] = [
  {
    label: 'audit_logs',
    sql: `DELETE FROM audit_logs
          WHERE user_id IN (SELECT id FROM t_users)
             OR entity_id IN (SELECT id FROM t_categories UNION SELECT id FROM t_subcategories
                              UNION SELECT id FROM t_items UNION SELECT id FROM t_customers
                              UNION SELECT id FROM t_transactions)`,
  },
  {
    label: 'idempotency_keys',
    sql: 'DELETE FROM idempotency_keys WHERE user_id IN (SELECT id FROM t_users)',
  },
  {
    label: 'transactions (refunds)',
    sql: `DELETE FROM transactions
          WHERE original_transaction_id IS NOT NULL AND id IN (SELECT id FROM t_transactions)`,
  },
  {
    label: 'transactions',
    sql: 'DELETE FROM transactions WHERE id IN (SELECT id FROM t_transactions)',
  },
  { label: 'items', sql: 'DELETE FROM items WHERE id IN (SELECT id FROM t_items)' },
  {
    label: 'subcategories',
    sql: 'DELETE FROM subcategories WHERE id IN (SELECT id FROM t_subcategories)',
  },
  { label: 'categories', sql: 'DELETE FROM categories WHERE id IN (SELECT id FROM t_categories)' },
  { label: 'customers', sql: 'DELETE FROM customers WHERE id IN (SELECT id FROM t_customers)' },
  // sessions, password reset tokens and permission overrides cascade with the user.
  { label: 'users', sql: 'DELETE FROM users WHERE id IN (SELECT id FROM t_users)' },
  // Per-test roles (e.g. `Dsh admin 1a2b3c`); role_permissions cascade. Skipped while in use.
  {
    label: 'roles',
    sql: `DELETE FROM roles
          WHERE name ~ '${TAGGED_NAME}'
            AND NOT EXISTS (SELECT 1 FROM users WHERE users.role_id = roles.id)`,
  },
];

async function run(client: PoolClient, dryRun: boolean): Promise<void> {
  await client.query('BEGIN');
  try {
    for (const sql of SELECTIONS) {
      await client.query(sql);
    }
    for (const step of DELETES) {
      if (dryRun) {
        continue;
      }
      const result = await client.query(step.sql);
      logger.info(`Deleted ${step.label}`, { rows: result.rowCount ?? 0 });
    }
    if (dryRun) {
      for (const table of ['users', 'categories', 'subcategories', 'items', 'customers']) {
        const { rows } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM t_${table}`);
        logger.info(`Would delete ${table}`, { rows: Number(rows[0]?.n ?? 0) });
      }
      const { rows } = await client.query<{ n: string }>('SELECT count(*) AS n FROM t_transactions');
      logger.info('Would delete transactions', { rows: Number(rows[0]?.n ?? 0) });
    }
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url || !isSafeTestDatabaseUrl(url)) {
    throw new Error('Refusing to clean: DATABASE_URL must point at a database ending in "_test"');
  }
  const dryRun = process.argv.includes('--dry-run');
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await run(client, dryRun);
    logger.info(dryRun ? 'Dry run complete, nothing deleted' : 'Test data cleaned');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  logger.error('Test data cleanup failed', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
