import { describe, expect, it, vi } from 'vitest';

vi.mock('@prisma/orm-postgres/orm-client', () => ({
  and: (...parts: unknown[]) => ({ and: parts }),
  or: (...parts: unknown[]) => ({ or: parts }),
}));
vi.mock('@/prisma/db', () => ({ db: {} }));

import {
  buildKeysetWhere,
  buildWhere,
  supportsKeyset,
  type ITransactionFilter,
  type ITransactionSort,
} from './repository';

type TNode = Record<string, unknown>;

/** Field proxy that records each comparison as a plain object. */
const proxy = (): object =>
  new Proxy(
    {},
    {
      get: (_target, field: string) => {
        const cmp =
          (op: string) =>
          (value: unknown): TNode => ({ field, op, value });
        return {
          eq: cmp('eq'),
          gt: cmp('gt'),
          gte: cmp('gte'),
          lt: cmp('lt'),
          lte: cmp('lte'),
          in: cmp('in'),
          ilike: cmp('ilike'),
          some: (fn: (row: object) => unknown) => ({ field, op: 'some', inner: fn(proxy()) }),
        };
      },
    },
  );

const ALL_TYPES = [{ types: ['income', 'expense', 'refund'], ownerId: null }] as const;
const base: ITransactionFilter = { access: ALL_TYPES, statuses: ['completed'] };
const where = (filter: ITransactionFilter): TNode[] =>
  (buildWhere(filter)(proxy()) as unknown as { and: TNode[] }).and;
const has = (nodes: TNode[], match: TNode): boolean =>
  nodes.some(node => Object.entries(match).every(([key, value]) => node[key] === value));

describe('buildWhere', () => {
  it('always restricts by status and the readable types, with no list conditions when absent', () => {
    const nodes = where(base);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toMatchObject({ field: 'status', op: 'in', value: ['completed'] });
    expect(nodes[1]).toMatchObject({ field: 'type', op: 'in', value: ['income', 'expense', 'refund'] });
  });

  it('limits an own-scope slice to the caller and composes list filters with AND', () => {
    const nodes = where({
      ...base,
      access: [{ types: ['income'], ownerId: 'u1' }],
      types: ['income'],
      categoryIds: ['c1'],
    });
    const slice = nodes.find(node => 'and' in node) as unknown as { and: TNode[] };
    expect(has(slice.and, { field: 'recordedById', op: 'eq', value: 'u1' })).toBe(true);
    expect(has(nodes, { field: 'categoryId', op: 'in' })).toBe(true);
  });

  it('ORs the slices when types are governed by different scopes', () => {
    const nodes = where({
      ...base,
      access: [
        { types: ['income', 'refund'], ownerId: null },
        { types: ['expense'], ownerId: 'u1' },
      ],
    });
    expect(nodes.some(node => 'or' in node)).toBe(true);
  });

  it('skips empty lists', () => {
    expect(where({ ...base, itemIds: [] })).toHaveLength(2);
  });

  it('builds date bounds', () => {
    const from = new Date('2026-01-01T00:00:00Z');
    const to = new Date('2026-02-01T00:00:00Z');
    const nodes = where({ ...base, from, toExclusive: to });
    expect(has(nodes, { field: 'occurredAt', op: 'gte', value: from })).toBe(true);
    expect(has(nodes, { field: 'occurredAt', op: 'lt', value: to })).toBe(true);
  });

  it('refundable=true: open incomes with a positive total', () => {
    const nodes = where({ ...base, refundable: true });
    expect(has(nodes, { field: 'type', op: 'eq', value: 'income' })).toBe(true);
    const open = nodes.find(node => 'and' in node) as { and: TNode[] };
    expect(open.and[0]).toMatchObject({ field: 'status', value: ['completed', 'partially_refunded'] });
    expect(open.and[1]).toMatchObject({ field: 'total', op: 'gt' });
  });

  it('refundable=false: incomes that are refunded, cancelled, draft or zero-value', () => {
    const nodes = where({ ...base, refundable: false });
    expect(has(nodes, { field: 'type', op: 'eq', value: 'income' })).toBe(true);
    const closed = nodes.find(node => 'or' in node) as { or: TNode[] };
    expect(closed.or[0]).toMatchObject({
      field: 'status',
      op: 'in',
      value: ['refunded', 'cancelled', 'draft'],
    });
    expect(closed.or[1]).toMatchObject({ field: 'total', op: 'lte' });
  });

  it('adds no refundable condition when undefined', () => {
    expect(has(where(base), { field: 'type', op: 'eq' })).toBe(false);
  });

  it('search matches text columns, relations, and exact totals for numeric input', () => {
    const text = where({ ...base, search: 'ann_%' }).find(node => 'or' in node) as { or: TNode[] };
    expect(text.or[0]).toMatchObject({ field: 'referenceNo', op: 'ilike', value: '%ann\\_\\%%' });
    expect(text.or.some(node => node['field'] === 'total')).toBe(false);
    const numeric = where({ ...base, search: '12.5' }).find(node => 'or' in node) as {
      or: TNode[];
    };
    expect(numeric.or.some(node => node['field'] === 'total' && node['value'] === '12.50')).toBe(true);
  });
});

describe('buildKeysetWhere', () => {
  const sort = (order: 'asc' | 'desc'): ITransactionSort => ({
    sortBy: 'occurredAt',
    sortOrder: order,
  });
  const cursor = { value: new Date('2026-05-01T00:00:00Z'), id: 'id-1' };

  it('is the plain filter when there is no cursor', () => {
    const nodes = (buildKeysetWhere(base, sort('desc'), null)(proxy()) as unknown as { and: TNode[] }).and;
    expect(nodes).toHaveLength(2);
  });

  it('descending: strictly before the cursor, ties broken by smaller id', () => {
    const top = buildKeysetWhere(base, sort('desc'), cursor)(proxy()) as unknown as { and: unknown[] };
    const next = top.and[1] as { or: [TNode, { and: TNode[] }] };
    expect(next.or[0]).toMatchObject({ field: 'occurredAt', op: 'lt', value: cursor.value });
    expect(next.or[1].and[0]).toMatchObject({ field: 'occurredAt', op: 'eq' });
    expect(next.or[1].and[1]).toMatchObject({ field: 'id', op: 'lt', value: 'id-1' });
  });

  it('ascending: strictly after the cursor, ties broken by larger id', () => {
    const top = buildKeysetWhere(base, sort('asc'), cursor)(proxy()) as unknown as { and: unknown[] };
    const next = top.and[1] as { or: [TNode, { and: TNode[] }] };
    expect(next.or[0]).toMatchObject({ op: 'gt' });
    expect(next.or[1].and[1]).toMatchObject({ field: 'id', op: 'gt' });
  });

  it('pages createdAt by offset', () => {
    expect(supportsKeyset({ sortBy: 'createdAt', sortOrder: 'asc' })).toBe(false);
    expect(supportsKeyset(sort('asc'))).toBe(true);
  });
});
