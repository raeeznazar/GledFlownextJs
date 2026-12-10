#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5d5ee6b5e778e4f4792fdac14510cfd19681c903bb963e900908611d6baeeef9/contract';
import endContract from '../../snapshots/5d5ee6b5e778e4f4792fdac14510cfd19681c903bb963e900908611d6baeeef9/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f7cd7dd99000dbfedda478635b7e29f2bfb8013e4eb8322c891e5a4930df1d67/contract';
import startContract from '../../snapshots/f7cd7dd99000dbfedda478635b7e29f2bfb8013e4eb8322c891e5a4930df1d67/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'categories',
        column: col('created_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'categories',
        column: col('updated_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'subcategories',
        column: col('created_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'subcategories',
        column: col('updated_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.alterColumnType({
        schema: 'public',
        table: 'categories',
        column: 'name',
        type: 'character varying(60)',
      }),
      this.alterColumnType({
        schema: 'public',
        table: 'subcategories',
        column: 'name',
        type: 'character varying(60)',
      }),
      this.createIndex({
        schema: 'public',
        table: 'subcategories',
        index: 'subcategories_category_id_status_sort_order_idx_94c0c427',
        columns: ['category_id', 'status', 'sort_order'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
