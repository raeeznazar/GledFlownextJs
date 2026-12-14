import { describe, expect, it, vi } from 'vitest';

import type { TTx } from '../common/db-helpers';

import type { IRawImportRow } from './import-columns';
import {
  assertNotAlreadyImported,
  claimKeyOf,
  contentHashOf,
  lockFileImport,
  recordFileImport,
} from './import-dedupe';

const HASH = 'a'.repeat(64);
const HOUR_MS = 3_600_000;

interface IFakeOptions {
  /** The stored claim, if any. */
  readonly claim?: { expiresAt: Date; responseBody: unknown } | null;
  /** Whether any transaction the claim lists is still there (not deleted, not cancelled). */
  readonly dataRemains?: boolean;
}

function fakeTx(options: IFakeOptions = {}) {
  const create = vi.fn(async () => ({}));
  const deleteAll = vi.fn(async () => undefined);
  const query = vi.fn(async () => [{ locked: 1 }]);
  const claimFirst = vi.fn(async () => options.claim ?? null);
  const transactionFirst = vi.fn(async () => (options.dataRemains ? { id: 't-1' } : null));
  const transactionWhere = vi.fn(() => ({ select: () => ({ first: transactionFirst }) }));
  const tx = {
    query,
    raw: { sql: () => ({ returnsRow: () => ({ build: () => ({}) }) }) },
    orm: {
      public: {
        IdempotencyKey: {
          where: () => ({ select: () => ({ first: claimFirst }), deleteAll }),
          create,
        },
        Transaction: { where: transactionWhere },
      },
    },
  } as unknown as TTx;
  return { tx, create, deleteAll, query, transactionWhere };
}

const BODY = { referenceNos: ['EXP-2026-000001'] };
const live = { expiresAt: new Date(Date.now() + HOUR_MS), responseBody: BODY };
const expired = { expiresAt: new Date(Date.now() - HOUR_MS), responseBody: BODY };

const row = (cells: IRawImportRow['cells'], rowNumber = 2): IRawImportRow => ({ rowNumber, cells });

describe('contentHashOf', () => {
  it('is the same for the same rows, wherever they sit in the sheet', () => {
    expect(contentHashOf([row({ amount: '5' }, 9)], 'expense')).toBe(
      contentHashOf([row({ amount: '5' }, 2)], 'expense'),
    );
  });

  it('changes when a cell changes', () => {
    expect(contentHashOf([row({ amount: '5' })], null)).not.toBe(
      contentHashOf([row({ amount: '6' })], null),
    );
  });

  it('changes with the sheet type', () => {
    expect(contentHashOf([row({ amount: '5' })], 'expense')).not.toBe(
      contentHashOf([row({ amount: '5' })], 'income'),
    );
  });
});

describe('claimKeyOf', () => {
  it('is uuid-shaped and deterministic', () => {
    expect(claimKeyOf(HASH)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(claimKeyOf(HASH)).toBe(claimKeyOf(HASH));
  });
});

describe('lockFileImport', () => {
  it('takes the content lock and lets a never-imported file through', async () => {
    const { tx, query } = fakeTx();

    await expect(lockFileImport(tx, HASH)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledOnce();
  });

  it('refuses a file whose claim is live and whose transactions still exist', async () => {
    const { tx } = fakeTx({ claim: live, dataRemains: true });

    await expect(lockFileImport(tx, HASH)).rejects.toMatchObject({
      status: 409,
      code: 'IMPORT_DUPLICATE',
    });
  });

  it('lets the file in again once its transactions were deleted or cancelled', async () => {
    const { tx } = fakeTx({ claim: live, dataRemains: false });

    await expect(lockFileImport(tx, HASH)).resolves.toBeUndefined();
  });

  it('lets the file in again once the claim has expired, without looking at the data', async () => {
    const { tx, transactionWhere } = fakeTx({ claim: expired, dataRemains: true });

    await expect(lockFileImport(tx, HASH)).resolves.toBeUndefined();
    expect(transactionWhere).not.toHaveBeenCalled();
  });

  it('treats a claim with no recorded transactions as not live', async () => {
    const { tx } = fakeTx({
      claim: { expiresAt: live.expiresAt, responseBody: {} },
      dataRemains: true,
    });

    await expect(lockFileImport(tx, HASH)).resolves.toBeUndefined();
  });
});

describe('recordFileImport', () => {
  it('replaces any old claim and stores the reference numbers this import created', async () => {
    const { tx, create, deleteAll } = fakeTx();

    await recordFileImport(tx, 'user-1', HASH, ['EXP-2026-000007', 'INC-2026-000003']);

    expect(deleteAll).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        key: claimKeyOf(HASH),
        userId: 'user-1',
        endpoint: 'IMPORT FILE',
        responseBody: { referenceNos: ['EXP-2026-000007', 'INC-2026-000003'] },
      }),
    );
  });
});

describe('assertNotAlreadyImported', () => {
  it('passes when there is no claim', async () => {
    await expect(assertNotAlreadyImported(fakeTx().tx, HASH)).resolves.toBeUndefined();
  });

  it('passes when the imported transactions are gone', async () => {
    const { tx } = fakeTx({ claim: live, dataRemains: false });

    await expect(assertNotAlreadyImported(tx, HASH)).resolves.toBeUndefined();
  });

  it('refuses a live claim without taking any lock', async () => {
    const { tx, query } = fakeTx({ claim: live, dataRemains: true });

    await expect(assertNotAlreadyImported(tx, HASH)).rejects.toMatchObject({
      code: 'IMPORT_DUPLICATE',
    });
    expect(query).not.toHaveBeenCalled();
  });
});
