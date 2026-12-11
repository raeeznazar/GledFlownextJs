#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1245704c4749493d2af1dcfa672fea5fbb784fa7367c27115bfec5388771e7a9/contract';
import endContract from '../../snapshots/1245704c4749493d2af1dcfa672fea5fbb784fa7367c27115bfec5388771e7a9/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ca625c5cbff1bda379bfd96a214292e533057a9fe7da72a2a24a7f53106f17d7/contract';
import startContract from '../../snapshots/ca625c5cbff1bda379bfd96a214292e533057a9fe7da72a2a24a7f53106f17d7/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'day_closing_payment_method_totals',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('day_closing_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('expected_amount', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('payment_method_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('payment_method_name', 'character varying(60)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 60 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'day_closings',
        columns: [
          col('actual_cash', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('business_timezone', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('cash_variance', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('closed_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('closed_by', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('closing_date', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expected_cash', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('closed'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('variance_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('day_closings_actual_cash_non_negative_c0bc8ce9', sql`actual_cash >= 0`),
          checkExpression('day_closings_status_check_d46bc781', sql`"status" IN ('closed')`),
          checkExpression(
            'day_closings_variance_consistent_9522a66b',
            sql`cash_variance = actual_cash - expected_cash`,
          ),
          checkExpression(
            'day_closings_variance_needs_reason_a02a126f',
            sql`cash_variance = 0 OR (variance_reason IS NOT NULL AND length(btrim(variance_reason)) > 0)`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'day_closings',
        constraint: 'day_closings_closing_date_key',
        columns: ['closing_date'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'day_closing_payment_method_totals',
        index: 'dcpmt_closing_idx_ec600ec3',
        columns: ['day_closing_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'day_closing_payment_method_totals',
        index: 'dcpmt_closing_method_unique_13d8e689',
        columns: ['day_closing_id', 'payment_method_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'day_closing_payment_method_totals',
        index: 'dcpmt_method_idx_fed8aa63',
        columns: ['payment_method_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'day_closings',
        index: 'day_closings_closed_at_idx_15fac1f4',
        columns: ['closed_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'day_closings',
        index: 'day_closings_closed_by_idx_e9198667',
        columns: ['closed_by'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'day_closing_payment_method_totals',
        foreignKey: {
          name: 'day_closing_payment_method_totals_day_closing_id_fkey',
          columns: ['day_closing_id'],
          references: { schema: 'public', table: 'day_closings', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'day_closing_payment_method_totals',
        foreignKey: {
          name: 'day_closing_payment_method_totals_payment_method_id_fkey',
          columns: ['payment_method_id'],
          references: { schema: 'public', table: 'payment_methods', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'day_closings',
        foreignKey: {
          name: 'day_closings_closed_by_fkey',
          columns: ['closed_by'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
