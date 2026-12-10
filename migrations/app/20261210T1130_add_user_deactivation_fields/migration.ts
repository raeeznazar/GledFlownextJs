#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1b8cc2d10a61c02ecb6dac99d672ec608db846d84afa3b585e4b47f8ce6e4696/contract';
import endContract from '../../snapshots/1b8cc2d10a61c02ecb6dac99d672ec608db846d84afa3b585e4b47f8ce6e4696/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d514fc2161c3a13e5a470e611da80b03a635ad88c7a02f985bf23bd4ecc382a7/contract';
import startContract from '../../snapshots/d514fc2161c3a13e5a470e611da80b03a635ad88c7a02f985bf23bd4ecc382a7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'users',
        column: col('created_by_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'users',
        column: col('deactivated_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'users',
        column: col('deactivated_by_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'users',
        column: col('deactivation_reason', 'character varying(500)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
