import { describe, expect, it, vi } from 'vitest';

import { hashRequest, parseIdempotencyKey, runIdempotent } from './idempotency.service';
import type { TTx } from '../common/db-helpers';

const KEY = '3f2b8c1e-6d4a-4b7e-9c11-5a0e2f7d8b90';
const USER = 'user-1';

describe('hashRequest', () => {
  it('ignores property order, undefined values and nested ordering', () => {
    const a = hashRequest({ a: 1, b: { y: 2, x: 1 }, c: undefined });
    const b = hashRequest({ b: { x: 1, y: 2 }, a: 1 });
    expect(a).toBe(b);
  });

  it('changes when a value changes or arrays reorder', () => {
    expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 }));
    expect(hashRequest({ a: [1, 2] })).not.toBe(hashRequest({ a: [2, 1] }));
  });

  it('serialises dates as ISO strings', () => {
    expect(hashRequest({ at: new Date('2026-01-01T00:00:00Z') })).toBe(
      hashRequest({ at: '2026-01-01T00:00:00.000Z' }),
    );
  });
});

describe('parseIdempotencyKey', () => {
  it('requires a UUID v4 and lowercases it', () => {
    expect(parseIdempotencyKey(` ${KEY.toUpperCase()} `)).toBe(KEY);
    expect(() => parseIdempotencyKey(null)).toThrow(/required/);
    expect(() => parseIdempotencyKey('nope')).toThrow(/UUID v4/);
  });
});

interface IStoredKey {
  requestHash: string;
  endpoint: string;
  responseStatus: number;
  responseBody: unknown;
  expiresAt: Date;
}

const fakeTx = (
  stored: IStoredKey | null,
): { tx: TTx; created: unknown[]; deleted: number; purged: number } => {
  const state = { created: [] as unknown[], deleted: 0, purged: 0 };
  const model = {
    where: (arg: unknown) => ({
      first: async () => stored,
      // An object filter is this key's own row; a function predicate is the table-wide purge.
      delete: async () => {
        state.deleted += 1;
      },
      deleteAll: async () => {
        state.purged += typeof arg === 'function' ? 1 : 0;
      },
    }),
    create: async (row: unknown) => {
      state.created.push(row);
    },
  };
  const tx = {
    query: async () => [],
    raw: { sql: () => ({ returnsRow: () => ({ build: () => ({}) }) }) },
    orm: { public: { IdempotencyKey: model } },
  } as unknown as TTx;
  return {
    tx,
    created: state.created,
    get deleted() {
      return state.deleted;
    },
    get purged() {
      return state.purged;
    },
  };
};

const context = { userId: USER, key: KEY, endpoint: 'POST /transactions', requestHash: 'h1' };

describe('runIdempotent', () => {
  it('runs the work once and stores the response with a TTL', async () => {
    const harness = fakeTx(null);
    const work = vi.fn(async () => ({ status: 201, data: { id: 'a' } }));
    const result = await runIdempotent(harness.tx, context, work);
    expect(result).toEqual({ replayed: false, status: 201, data: { id: 'a' } });
    expect(work).toHaveBeenCalledOnce();
    expect(harness.created).toHaveLength(1);
    expect(harness.purged).toBe(0);
  });

  it('replays the stored response for the same request without running the work', async () => {
    const harness = fakeTx({
      requestHash: 'h1',
      endpoint: context.endpoint,
      responseStatus: 201,
      responseBody: { id: 'a' },
      expiresAt: new Date(Date.now() + 60_000),
    });
    const work = vi.fn();
    const result = await runIdempotent(harness.tx, context, work);
    expect(result).toEqual({ replayed: true, status: 201, data: { id: 'a' } });
    expect(work).not.toHaveBeenCalled();
  });

  it('conflicts (409) when the key is reused with a different body or endpoint', async () => {
    const stored = {
      requestHash: 'other',
      endpoint: context.endpoint,
      responseStatus: 201,
      responseBody: {},
      expiresAt: new Date(Date.now() + 60_000),
    };
    await expect(runIdempotent(fakeTx(stored).tx, context, vi.fn())).rejects.toMatchObject({
      status: 409,
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    const otherEndpoint = { ...stored, requestHash: 'h1', endpoint: 'POST /other' };
    await expect(runIdempotent(fakeTx(otherEndpoint).tx, context, vi.fn())).rejects.toMatchObject({
      status: 409,
    });
  });

  it('ignores an expired row for the current key: deletes only it and runs the work again', async () => {
    const harness = fakeTx({
      requestHash: 'h1',
      endpoint: context.endpoint,
      responseStatus: 201,
      responseBody: { id: 'old' },
      expiresAt: new Date(Date.now() - 1000),
    });
    const work = vi.fn(async () => ({ status: 201, data: { id: 'new' } }));
    const result = await runIdempotent(harness.tx, context, work);
    expect(result.replayed).toBe(false);
    expect(result.data).toEqual({ id: 'new' });
    expect(harness.deleted).toBe(1);
    expect(harness.purged).toBe(0);
  });
});
