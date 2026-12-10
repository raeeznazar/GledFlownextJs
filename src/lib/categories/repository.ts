import { and, or } from '@prisma/orm-postgres/orm-client';

import type { Models } from '@/prisma/contract';

import { EntityStatus, StatusFilter } from '../common/constants';
import {
  asFieldProxy,
  escapeLike,
  type TCondition,
  type TFieldProxy,
  type TOrmHost,
  type TRawHost,
} from '../common/db-helpers';

import {
  MAX_CATEGORIES_LISTED,
  NAME_CONFLICT_PROBE_LIMIT,
  SORT_ORDER_STEP, type TCategoryKind,
} from './constants';
import type { TCategoryListQuery } from './schemas';

/** Scalar columns only: the ORM's plain `first()` / `all()` rows carry no relations. */
export type TCategoryRow = Omit<Models.public_Category, 'items' | 'subcategories' | 'transactions'>;
export type TSubcategoryRow = Omit<
  Models.public_Subcategory,
  'category' | 'items' | 'transactions'
>;

/** Exact, case-insensitive match (ILIKE with every wildcard escaped). */
const exactPattern = (value: string): string => escapeLike(value);

export async function findCategory(host: TOrmHost, id: string): Promise<TCategoryRow | null> {
  return host.orm.public.Category.where({ id }).first();
}

/**
 * Locks the category row until the surrounding transaction ends. `exclusive` (FOR UPDATE)
 * additionally blocks concurrent inserts of rows that reference it (their FK check takes a
 * shared key lock), which a kind change needs; status/name changes use the weaker lock.
 */
export async function lockCategory(
  host: TOrmHost,
  id: string,
  exclusive = false,
): Promise<TCategoryRow | null> {
  const query = host.orm.public.Category.where({ id });
  return (exclusive ? query.forUpdate() : query.forNoKeyUpdate()).first();
}

export async function findSubcategory(host: TOrmHost, id: string): Promise<TSubcategoryRow | null> {
  return host.orm.public.Subcategory.where({ id }).first();
}

export async function lockSubcategory(host: TOrmHost, id: string): Promise<TSubcategoryRow | null> {
  return host.orm.public.Subcategory.where({ id }).forNoKeyUpdate().first();
}

export async function listSubcategories(
  host: TOrmHost,
  categoryId: string,
): Promise<TSubcategoryRow[]> {
  return host.orm.public.Subcategory.where({ categoryId })
    .orderBy([s => s.sortOrder.asc(), s => s.name.asc(), s => s.id.asc()])
    .all();
}

/** Another category with the same name (case-insensitive) in the same kind. */
export async function findCategoryNameConflict(
  host: TOrmHost,
  kind: TCategoryKind,
  name: string,
  excludeId?: string,
): Promise<TCategoryRow | null> {
  // The unique index allows at most one match, so two rows are enough to find "another one".
  const rows = await host.orm.public.Category.where(c =>
    and(c.kind.eq(kind), c.name.ilike(exactPattern(name))),
  )
    .limit(NAME_CONFLICT_PROBE_LIMIT)
    .all();
  return rows.find(row => row.id !== excludeId) ?? null;
}

export async function findSubcategoryNameConflict(
  host: TOrmHost,
  categoryId: string,
  name: string,
  excludeId?: string,
): Promise<TSubcategoryRow | null> {
  const rows = await host.orm.public.Subcategory.where(s =>
    and(s.categoryId.eq(categoryId), s.name.ilike(exactPattern(name))),
  )
    .limit(NAME_CONFLICT_PROBE_LIMIT)
    .all();
  return rows.find(row => row.id !== excludeId) ?? null;
}

/** Default display order: after the last category of the kind (1-based, like the spec sample). */
export async function nextCategorySortOrder(host: TOrmHost, kind: TCategoryKind): Promise<number> {
  const result = await host.orm.public.Category.where({ kind }).aggregate(aggregate => ({
    highest: aggregate.max('sortOrder'),
  }));
  return (result.highest ?? 0) + SORT_ORDER_STEP;
}

export async function nextSubcategorySortOrder(
  host: TOrmHost,
  categoryId: string,
): Promise<number> {
  const result = await host.orm.public.Subcategory.where({ categoryId }).aggregate(aggregate => ({
    highest: aggregate.max('sortOrder'),
  }));
  return (result.highest ?? 0) + SORT_ORDER_STEP;
}

export interface ICategoryUsage {
  readonly transactionCount: number;
  readonly itemCount: number;
  readonly activeSubcategoryCount: number;
  readonly lastUsedAt: Date | null;
}

/** Counts every historical row, including those under an inactive category. */
export async function getCategoryUsage(
  host: TOrmHost,
  categoryId: string,
): Promise<ICategoryUsage> {
  const orm = host.orm.public;
  const [transactions, items, subcategories] = await Promise.all([
    orm.Transaction.where({ categoryId }).aggregate(aggregate => ({
      total: aggregate.count(),
      lastUsedAt: aggregate.max('occurredAt'),
    })),
    orm.Item.where({ categoryId }).aggregate(aggregate => ({ total: aggregate.count() })),
    orm.Subcategory.where({ categoryId, status: EntityStatus.Active }).aggregate(aggregate => ({
      total: aggregate.count(),
    })),
  ]);
  return {
    transactionCount: transactions.total,
    itemCount: items.total,
    activeSubcategoryCount: subcategories.total,
    lastUsedAt: transactions.lastUsedAt,
  };
}

/** True when any transaction or item references the category (kind-lock rule): one EXISTS. */
export async function isCategoryReferenced(
  host: TOrmHost & TRawHost,
  categoryId: string,
): Promise<boolean> {
  const rows = await host.query(
    host.raw.sql`
      SELECT (EXISTS (SELECT 1 FROM transactions WHERE category_id = ${categoryId}::uuid)
           OR EXISTS (SELECT 1 FROM items WHERE category_id = ${categoryId}::uuid)) AS referenced`
      .returnsRow({ referenced: { codecId: 'pg/bool@1', nullable: false } })
      .build(),
  );
  return (rows as Array<{ referenced: boolean }>)[0]?.referenced === true;
}

/**
 * CAT-01 query. A category is listed when it matches kind/status and, if searching, when its
 * own name or one of its (status-matching) subcategory names matches.
 */
export async function listCategories(
  host: TOrmHost,
  query: TCategoryListQuery,
): Promise<TCategoryRow[]> {
  const orm = host.orm.public;
  const pattern = query.search ? `%${escapeLike(query.search)}%` : null;

  const categories = await orm.Category.where((row: object): TCondition => {
    const c = asFieldProxy(row);
    const conditions: TCondition[] = [];
    if (query.kind) {
      conditions.push(c['kind'].eq(query.kind));
    }
    if (query.status !== StatusFilter.All) {
      conditions.push(c['status'].eq(query.status));
    }
    if (pattern) {
      const subMatch = c['subcategories'].some((s: TFieldProxy) =>
        query.status === StatusFilter.All
          ? s['name'].ilike(pattern)
          : and(s['name'].ilike(pattern), s['status'].eq(query.status)),
      );
      conditions.push(or(c['name'].ilike(pattern), subMatch));
    }
    return and(...conditions);
  })
    .orderBy([c => c.sortOrder.asc(), c => c.kind.asc(), c => c.name.asc(), c => c.id.asc()])
    .limit(MAX_CATEGORIES_LISTED + 1)
    .all();

  return categories;
}

export async function listSubcategoriesFor(
  host: TOrmHost,
  categoryIds: readonly string[],
  query: TCategoryListQuery,
): Promise<TSubcategoryRow[]> {
  if (categoryIds.length === 0) {
    return [];
  }
  return host.orm.public.Subcategory.where((row: object): TCondition => {
    const s = asFieldProxy(row);
    return query.status === StatusFilter.All
      ? s['categoryId'].in([...categoryIds])
      : and(s['categoryId'].in([...categoryIds]), s['status'].eq(query.status));
  })
    .orderBy([s => s.sortOrder.asc(), s => s.name.asc(), s => s.id.asc()])
    .all();
}
