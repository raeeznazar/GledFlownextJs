#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5d5ee6b5e778e4f4792fdac14510cfd19681c903bb963e900908611d6baeeef9/contract';
import startContract from '../../snapshots/5d5ee6b5e778e4f4792fdac14510cfd19681c903bb963e900908611d6baeeef9/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d4729d67618e274da0e7762290f0527cf1f4d41f7a065b52d81175c98953a8f3/contract';
import endContract from '../../snapshots/d4729d67618e274da0e7762290f0527cf1f4d41f7a065b52d81175c98953a8f3/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'items',
        column: col('created_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'items',
        column: col('updated_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
