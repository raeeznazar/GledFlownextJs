#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1875b4554e7461dfd03d2e76a0f505e049ed633285ed5393ebc65f5967315d41/contract';
import endContract from '../../snapshots/1875b4554e7461dfd03d2e76a0f505e049ed633285ed5393ebc65f5967315d41/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b0ae0ba5831aae2d8be0d4bb1d12213e371a611dff1e00c3cbe6be043992b4dd/contract';
import startContract from '../../snapshots/b0ae0ba5831aae2d8be0d4bb1d12213e371a611dff1e00c3cbe6be043992b4dd/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'customers',
        column: col('company', 'character varying(120)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
