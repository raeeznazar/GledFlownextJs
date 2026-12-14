import { describe, expect, it, vi } from 'vitest';

import type { TTx } from '../common/db-helpers';

import { reserveReferenceNumbers } from './reference-number.service';

const txReturning = (lastValue: number | null): { tx: TTx; query: ReturnType<typeof vi.fn> } => {
  const query = vi.fn(async () => (lastValue === null ? [] : [{ last_value: lastValue }]));
  const build = vi.fn(() => ({}));
  const tx = {
    query,
    raw: { sql: () => ({ returnsRow: () => ({ build }) }) },
  } as unknown as TTx;
  return { tx, query };
};

describe('reserveReferenceNumbers', () => {
  it('returns a consecutive block ending at the counter value', async () => {
    const { tx } = txReturning(12);

    const numbers = await reserveReferenceNumbers(tx, 'income', 2026, 3);

    expect(numbers).toEqual(['INC-2026-000010', 'INC-2026-000011', 'INC-2026-000012']);
  });

  it('touches the counter once for the whole block', async () => {
    const { tx, query } = txReturning(5);

    await reserveReferenceNumbers(tx, 'expense', 2026, 5);

    expect(query).toHaveBeenCalledOnce();
  });

  it('does not touch the counter for an empty block', async () => {
    const { tx, query } = txReturning(1);

    expect(await reserveReferenceNumbers(tx, 'income', 2026, 0)).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('fails loudly when the counter returns no row', async () => {
    const { tx } = txReturning(null);

    await expect(reserveReferenceNumbers(tx, 'income', 2026, 1)).rejects.toThrow(/counter/);
  });
});
