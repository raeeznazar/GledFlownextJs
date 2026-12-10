#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2ed05c6e780b7c091105c382192020139cfe0e067d77ccffcf3171410b36f5d0/contract';
import startContract from '../../snapshots/2ed05c6e780b7c091105c382192020139cfe0e067d77ccffcf3171410b36f5d0/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d514fc2161c3a13e5a470e611da80b03a635ad88c7a02f985bf23bd4ecc382a7/contract';
import endContract from '../../snapshots/d514fc2161c3a13e5a470e611da80b03a635ad88c7a02f985bf23bd4ecc382a7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'roles',
        column: col('experience', 'text', {
          notNull: true,
          default: lit('operations'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'roles',
        constraint: 'roles_experience_check_798c9ff4',
        expression: sql`"experience" IN ('operations', 'intelligence')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
