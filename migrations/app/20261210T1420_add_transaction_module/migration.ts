#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1b8cc2d10a61c02ecb6dac99d672ec608db846d84afa3b585e4b47f8ce6e4696/contract';
import startContract from '../../snapshots/1b8cc2d10a61c02ecb6dac99d672ec608db846d84afa3b585e4b47f8ce6e4696/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f7cd7dd99000dbfedda478635b7e29f2bfb8013e4eb8322c891e5a4930df1d67/contract';
import endContract from '../../snapshots/f7cd7dd99000dbfedda478635b7e29f2bfb8013e4eb8322c891e5a4930df1d67/contract.json' with { type: 'json' };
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
        table: 'categories',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('sort_order', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('categories_kind_check_b41c5ee8', sql`"kind" IN ('income', 'expense')`),
          checkExpression(
            'categories_status_check_11063666',
            sql`"status" IN ('active', 'inactive')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'customers',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('email', 'character varying(160)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 160 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('notes', 'character varying(500)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('phone', 'character varying(20)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 20 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'customers_status_check_11063666',
            sql`"status" IN ('active', 'inactive')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'idempotency_keys',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('endpoint', 'character varying(200)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 200 } },
          }),
          col('expires_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('key', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('request_hash', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('response_body', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('response_status', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'items',
        columns: [
          col('category_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('default_price', 'numeric(14,2)', {
            notNull: true,
            default: fn(sql`0`),
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('item_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('standard_cost', 'numeric(14,2)', {
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subcategory_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('items_default_price_non_negative_32e9610d', sql`default_price >= 0`),
          checkExpression(
            'items_item_type_check_3e688b45',
            sql`"item_type" IN ('product', 'service')`,
          ),
          checkExpression(
            'items_standard_cost_non_negative_915e0735',
            sql`standard_cost IS NULL OR standard_cost >= 0`,
          ),
          checkExpression('items_status_check_11063666', sql`"status" IN ('active', 'inactive')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'payment_methods',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'character varying(60)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 60 } },
          }),
          col('sort_order', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'payment_methods_status_check_11063666',
            sql`"status" IN ('active', 'inactive')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'reference_counters',
        columns: [
          col('last_value', 'int8', {
            notNull: true,
            default: fn(sql`0`),
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('year', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['type', 'year']),
          checkExpression(
            'reference_counters_type_check_dd805fbc',
            sql`"type" IN ('income', 'expense', 'refund')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'subcategories',
        columns: [
          col('category_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('sort_order', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'subcategories_status_check_11063666',
            sql`"status" IN ('active', 'inactive')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'transactions',
        columns: [
          col('cancelled_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('cancelled_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('cancelled_reason', 'character varying(500)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('category_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('customer_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('discount_amount', 'numeric(14,2)', {
            notNull: true,
            default: fn(sql`0`),
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('item_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('original_transaction_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('payee_name', 'character varying(120)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
          }),
          col('payment_method_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('print_bill', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('quantity', 'numeric(12,3)', {
            notNull: true,
            default: fn(sql`1`),
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 12, scale: 3 } },
          }),
          col('recorded_by', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reference_no', 'character varying(32)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('refund_reason', 'character varying(500)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('refunded_amount', 'numeric(14,2)', {
            notNull: true,
            default: fn(sql`0`),
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('remarks', 'character varying(500)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('completed'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subcategory_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('subtotal', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('total', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unit_cost', 'numeric(14,2)', {
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('unit_price', 'numeric(14,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 2 } },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'transactions_amounts_non_negative_a2ff72e9',
            sql`unit_price >= 0 AND subtotal >= 0`,
          ),
          checkExpression(
            'transactions_cancelled_consistent_ad2243f3',
            sql`(status = 'cancelled') = (cancelled_at IS NOT NULL)`,
          ),
          checkExpression(
            'transactions_discount_in_range_fc454c84',
            sql`discount_amount >= 0 AND discount_amount <= subtotal`,
          ),
          checkExpression(
            'transactions_expense_shape_019f5034',
            sql`type <> 'expense' OR (customer_id IS NULL AND item_id IS NULL AND discount_amount = 0 AND quantity = 1)`,
          ),
          checkExpression('transactions_quantity_positive_4402679f', sql`quantity > 0`),
          checkExpression(
            'transactions_refund_requires_original_a0ddcd32',
            sql`(type = 'refund') = (original_transaction_id IS NOT NULL)`,
          ),
          checkExpression(
            'transactions_refund_shape_380458db',
            sql`type <> 'refund' OR (total > 0 AND refund_reason IS NOT NULL AND refunded_amount = 0)`,
          ),
          checkExpression(
            'transactions_refund_status_income_only_3331eeac',
            sql`status NOT IN ('partially_refunded', 'refunded') OR type = 'income'`,
          ),
          checkExpression(
            'transactions_refunded_in_range_5bc264d2',
            sql`refunded_amount >= 0 AND refunded_amount <= total`,
          ),
          checkExpression(
            'transactions_status_check_6b89b5a0',
            sql`"status" IN ('completed', 'partially_refunded', 'refunded', 'cancelled', 'draft')`,
          ),
          checkExpression(
            'transactions_total_consistent_808f088d',
            sql`total = subtotal - discount_amount`,
          ),
          checkExpression('transactions_total_non_negative_80ff4d1c', sql`total >= 0`),
          checkExpression(
            'transactions_type_check_dd805fbc',
            sql`"type" IN ('income', 'expense', 'refund')`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'audit_logs',
        column: col('changes', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'audit_logs',
        column: col('entity_label', 'character varying(120)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'audit_logs',
        column: col('platform', 'character varying(32)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'audit_logs',
        column: col('reason', 'character varying(500)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'audit_logs',
        column: col('request_id', 'character varying(64)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'idempotency_keys',
        constraint: 'idempotency_keys_user_id_key_key',
        columns: ['user_id', 'key'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'transactions',
        constraint: 'transactions_reference_no_key',
        columns: ['reference_no'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_logs',
        index: 'audit_logs_entity_type_entity_id_created_at_idx_e7c1db11',
        columns: ['entity_type', 'entity_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_logs',
        index: 'audit_logs_request_id_idx_0aa129e0',
        columns: ['request_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'categories',
        index: 'categories_kind_name_lower_unique_db7d4847',
        expression: sql`kind, lower(name)`,
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'categories',
        index: 'categories_kind_status_sort_order_idx_70aac699',
        columns: ['kind', 'status', 'sort_order'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'customers',
        index: 'customers_phone_unique_cb597716',
        columns: ['phone'],
        extras: { where: sql`phone IS NOT NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'customers',
        index: 'customers_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'idempotency_keys',
        index: 'idempotency_keys_expires_at_idx_35365ada',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'idempotency_keys',
        index: 'idempotency_keys_user_id_idx_6c952402',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'items',
        index: 'items_category_id_idx_da7213d4',
        columns: ['category_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'items',
        index: 'items_name_lower_unique_e40b0be1',
        expression: sql`lower(name)`,
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'items',
        index: 'items_status_category_id_idx_324d43fe',
        columns: ['status', 'category_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'items',
        index: 'items_subcategory_id_idx_0f0f2ad8',
        columns: ['subcategory_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_methods',
        index: 'payment_methods_name_lower_unique_e40b0be1',
        expression: sql`lower(name)`,
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'subcategories',
        index: 'subcategories_category_id_idx_da7213d4',
        columns: ['category_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subcategories',
        index: 'subcategories_category_name_lower_unique_e23def8d',
        expression: sql`category_id, lower(name)`,
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_cancelled_by_idx_894c9cde',
        columns: ['cancelled_by'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_category_id_idx_da7213d4',
        columns: ['category_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_category_id_occurred_at_idx_684124ee',
        columns: ['category_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_customer_id_idx_e16dfa6b',
        columns: ['customer_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_customer_id_occurred_at_idx_26420e1e',
        columns: ['customer_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_item_id_idx_4b8ce5fb',
        columns: ['item_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_item_id_occurred_at_idx_a23f7abc',
        columns: ['item_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_occurred_at_idx_6e70913f',
        columns: ['occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_original_transaction_id_idx_05f7de5b',
        columns: ['original_transaction_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_payment_method_id_idx_fed8aa63',
        columns: ['payment_method_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_recorded_by_idx_170cb200',
        columns: ['recorded_by'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_recorded_by_occurred_at_idx_3a41ebe7',
        columns: ['recorded_by', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_subcategory_id_idx_0f0f2ad8',
        columns: ['subcategory_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_type_status_occurred_at_idx_910c1b55',
        columns: ['type', 'status', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transactions',
        index: 'transactions_updated_by_idx_65a72f86',
        columns: ['updated_by'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'idempotency_keys',
        foreignKey: {
          name: 'idempotency_keys_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'items',
        foreignKey: {
          name: 'items_category_id_fkey',
          columns: ['category_id'],
          references: { schema: 'public', table: 'categories', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'items',
        foreignKey: {
          name: 'items_subcategory_id_fkey',
          columns: ['subcategory_id'],
          references: { schema: 'public', table: 'subcategories', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'subcategories',
        foreignKey: {
          name: 'subcategories_category_id_fkey',
          columns: ['category_id'],
          references: { schema: 'public', table: 'categories', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_category_id_fkey',
          columns: ['category_id'],
          references: { schema: 'public', table: 'categories', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_subcategory_id_fkey',
          columns: ['subcategory_id'],
          references: { schema: 'public', table: 'subcategories', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_item_id_fkey',
          columns: ['item_id'],
          references: { schema: 'public', table: 'items', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_customer_id_fkey',
          columns: ['customer_id'],
          references: { schema: 'public', table: 'customers', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_payment_method_id_fkey',
          columns: ['payment_method_id'],
          references: { schema: 'public', table: 'payment_methods', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_recorded_by_fkey',
          columns: ['recorded_by'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_updated_by_fkey',
          columns: ['updated_by'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_cancelled_by_fkey',
          columns: ['cancelled_by'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'transactions',
        foreignKey: {
          name: 'transactions_original_transaction_id_fkey',
          columns: ['original_transaction_id'],
          references: { schema: 'public', table: 'transactions', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
