#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1875b4554e7461dfd03d2e76a0f505e049ed633285ed5393ebc65f5967315d41/contract';
import startContract from '../../snapshots/1875b4554e7461dfd03d2e76a0f505e049ed633285ed5393ebc65f5967315d41/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/fb4c7fb44d065330730ea2fe8387c0d1d17d967171f21ef0ecf27240141c68c4/contract';
import endContract from '../../snapshots/fb4c7fb44d065330730ea2fe8387c0d1d17d967171f21ef0ecf27240141c68c4/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.alterColumnType({
        schema: 'public',
        table: 'transactions',
        column: 'remarks',
        type: 'character varying(2000)',
        operationClass: 'widening',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
