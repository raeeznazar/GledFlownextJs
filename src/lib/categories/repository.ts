import { and, or } from "@prisma/orm-postgres/orm-client";

import type { Models } from "@/prisma/contract";

import { EntityStatus, StatusFilter } from "../common/constants";
import {
  asFieldProxy,
  escapeLike,
  type TCondition,
  type TFieldProxy,
  type TOrmHost,
} from "../common/db-helpers";

import {
  MAX_CATEGORIES_LISTED,
  NAME_CONFLICT_PROBE_LIMIT,
  SORT_ORDER_STEP,
} from "./constants";
import type { TCategoryListQuery } from "./schemas";

/** Scalar columns only: the ORM's plain `first()` / `all()` rows carry no relations. */
export type TCategoryRow = Omit<
  Models.public_Category,
  "items" | "subcategories" | "transactions"
>;
export type TSubcategoryRow = Omit<
  Models.public_Subcategory,
  "category" | "items" | "transactions"
>;

/** Exact, case-insensitive match (ILIKE with every wildcard escaped). */
const exactPattern = (value: string): string => escapeLike(value);

export async function findCategory(
  host: TOrmHost,
  id: string,
): Promise<TCategoryRow | null> {
  return host.orm.public.Category.where({ id }).first();
}

/**
 * Locks the category row until the surrounding transaction ends (FOR NO KEY UPDATE: status and
 * name changes do not block concurrent inserts of rows that reference it).
 */
export async function lockCategory(
  host: TOrmHost,
  id: string,
): Promise<TCategoryRow | null> {
  return host.orm.public.Category.where({ id }).forNoKeyUpdate().first();
}

export async function findSubcategory(
  host: TOrmHost,
  id: string,
): Promise<TSubcategoryRow | null> {
  return host.orm.public.Subcategory.where({ id }).first();
}

export async function lockSubcategory(
  host: TOrmHost,
  id: string,
): Promise<TSubcategoryRow | null> {
  return host.orm.public.Subcategory.where({ id }).forNoKeyUpdate().first();
}

export async function listSubcategories(
  host: TOrmHost,
  categoryId: string,
): Promise<TSubcategoryRow[]> {
  return host.orm.public.Subcategory.where({ categoryId })
    .orderBy([(s) => s.sortOrder.asc(), (s) => s.name.asc(), (s) => s.id.asc()])
    .all();
}

/** Another category with the same name (case-insensitive). */
export async function findCategoryNameConflict(
  host: TOrmHost,
  name: string,
  excludeId?: string,
): Promise<TCategoryRow | null> {
  // The unique index allows at most one match, so two rows are enough to find "another one".
  const rows = await host.orm.public.Category.where((c) =>
    c.name.ilike(exactPattern(name)),
  )
    .limit(NAME_CONFLICT_PROBE_LIMIT)
    .all();
  return rows.find((row) => row.id !== excludeId) ?? null;
}

export async function findSubcategoryNameConflict(
  host: TOrmHost,
  categoryId: string,
  name: string,
  excludeId?: string,
): Promise<TSubcategoryRow | null> {
  const rows = await host.orm.public.Subcategory.where((s) =>
    and(s.categoryId.eq(categoryId), s.name.ilike(exactPattern(name))),
  )
    .limit(NAME_CONFLICT_PROBE_LIMIT)
    .all();
  return rows.find((row) => row.id !== excludeId) ?? null;
}

/** Default display order: after the last category (1-based, like the spec sample). */
export async function nextCategorySortOrder(host: TOrmHost): Promise<number> {
  const result = await host.orm.public.Category.aggregate((aggregate) => ({
    highest: aggregate.max("sortOrder"),
  }));
  return (result.highest ?? 0) + SORT_ORDER_STEP;
}

export async function nextSubcategorySortOrder(
  host: TOrmHost,
  categoryId: string,
): Promise<number> {
  const result = await host.orm.public.Subcategory.where({
    categoryId,
  }).aggregate((aggregate) => ({
    highest: aggregate.max("sortOrder"),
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
    orm.Transaction.where({ categoryId }).aggregate((aggregate) => ({
      total: aggregate.count(),
      lastUsedAt: aggregate.max("occurredAt"),
    })),
    orm.Item.where({ categoryId }).aggregate((aggregate) => ({
      total: aggregate.count(),
    })),
    orm.Subcategory.where({
      categoryId,
      status: EntityStatus.Active,
    }).aggregate((aggregate) => ({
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
    if (query.status !== StatusFilter.All) {
      conditions.push(c["status"].eq(query.status));
    }
    if (pattern) {
      const subMatch = c["subcategories"].some((s: TFieldProxy) =>
        query.status === StatusFilter.All
          ? s["name"].ilike(pattern)
          : and(s["name"].ilike(pattern), s["status"].eq(query.status)),
      );
      conditions.push(or(c["name"].ilike(pattern), subMatch));
    }
    return and(...conditions);
  })
    .orderBy([(c) => c.sortOrder.asc(), (c) => c.name.asc(), (c) => c.id.asc()])
    .limit(MAX_CATEGORIES_LISTED + 1)
    .all();

  return categories;
}

export interface IReferenceCounts {
  readonly transactionCount: number;
  readonly itemCount: number;
}

/** Transactions and items that reference the category: any one blocks a hard delete. */
export async function countCategoryReferences(
  host: TOrmHost,
  categoryId: string,
): Promise<IReferenceCounts> {
  const orm = host.orm.public;
  const [transactions, items] = await Promise.all([
    orm.Transaction.where({ categoryId }).aggregate((aggregate) => ({
      total: aggregate.count(),
    })),
    orm.Item.where({ categoryId }).aggregate((aggregate) => ({
      total: aggregate.count(),
    })),
  ]);
  return { transactionCount: transactions.total, itemCount: items.total };
}

export async function countSubcategoryReferences(
  host: TOrmHost,
  subcategoryId: string,
): Promise<IReferenceCounts> {
  const orm = host.orm.public;
  const [transactions, items] = await Promise.all([
    orm.Transaction.where({ subcategoryId }).aggregate((aggregate) => ({
      total: aggregate.count(),
    })),
    orm.Item.where({ subcategoryId }).aggregate((aggregate) => ({
      total: aggregate.count(),
    })),
  ]);
  return { transactionCount: transactions.total, itemCount: items.total };
}

const NO_REFERENCES: IReferenceCounts = { transactionCount: 0, itemCount: 0 };

/** Reference counts for many subcategories in two grouped queries; absent ids have none. */
export async function countReferencesBySubcategory(
  host: TOrmHost,
  subcategoryIds: readonly string[],
): Promise<Map<string, IReferenceCounts>> {
  if (subcategoryIds.length === 0) {
    return new Map();
  }
  const orm = host.orm.public;
  const ids = [...subcategoryIds];
  const [transactions, items] = await Promise.all([
    orm.Transaction.where((row) => asFieldProxy(row)["subcategoryId"].in(ids))
      .groupBy("subcategoryId")
      .aggregate((aggregate) => ({ total: aggregate.count() })),
    orm.Item.where((row) => asFieldProxy(row)["subcategoryId"].in(ids))
      .groupBy("subcategoryId")
      .aggregate((aggregate) => ({ total: aggregate.count() })),
  ]);
  const counts = new Map<string, IReferenceCounts>();
  for (const row of transactions) {
    if (row.subcategoryId) {
      counts.set(row.subcategoryId, {
        ...NO_REFERENCES,
        transactionCount: row.total,
      });
    }
  }
  for (const row of items) {
    if (row.subcategoryId) {
      const current = counts.get(row.subcategoryId) ?? NO_REFERENCES;
      counts.set(row.subcategoryId, { ...current, itemCount: row.total });
    }
  }
  return counts;
}

export async function deleteSubcategoriesOf(
  host: TOrmHost,
  categoryId: string,
): Promise<void> {
  await host.orm.public.Subcategory.where({ categoryId }).deleteAll();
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
      ? s["categoryId"].in([...categoryIds])
      : and(s["categoryId"].in([...categoryIds]), s["status"].eq(query.status));
  })
    .orderBy([(s) => s.sortOrder.asc(), (s) => s.name.asc(), (s) => s.id.asc()])
    .all();
}
