import { createHash } from 'node:crypto';

import { db } from '@/prisma/db';

import { EntityStatus } from '../common/constants';

import { CategoryKind, LOOKUP_CACHE_TTL_MS, LOOKUP_VERSION_HASH_LENGTH } from './constants';

export interface ILookupSubcategory {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
}

export interface ILookupCategory {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly subcategories: readonly ILookupSubcategory[];
}

export interface ICategoryTree {
  readonly income: readonly ILookupCategory[];
  readonly expense: readonly ILookupCategory[];
}

export interface ICachedLookups {
  /** Content hash: identical on every instance for identical data, so it doubles as the ETag. */
  readonly version: string;
  readonly categories: ICategoryTree;
}

interface ICacheEntry {
  readonly value: ICachedLookups;
  readonly expiresAt: number;
}

let entry: ICacheEntry | null = null;
// Guards against a stale rebuild finishing after an invalidation.
let generation = 0;

/**
 * Active tree only: a category must be active, and a subcategory is listed only when both it
 * and its parent are active (an inactive parent hides the whole branch).
 */
async function buildCategoryTree(): Promise<ICategoryTree> {
  const orm = db.orm.public;
  const categories = await orm.Category.where({ status: EntityStatus.Active })
    .orderBy([c => c.sortOrder.asc(), c => c.name.asc(), c => c.id.asc()])
    .all();
  const subcategories = await orm.Subcategory.where({ status: EntityStatus.Active })
    .orderBy([s => s.sortOrder.asc(), s => s.name.asc(), s => s.id.asc()])
    .all();

  const byCategory = new Map<string, ILookupSubcategory[]>();
  for (const sub of subcategories) {
    const list = byCategory.get(sub.categoryId) ?? [];
    list.push({ id: sub.id, name: sub.name, sortOrder: sub.sortOrder });
    byCategory.set(sub.categoryId, list);
  }
  const tree: { income: ILookupCategory[]; expense: ILookupCategory[] } = {
    income: [],
    expense: [],
  };
  for (const category of categories) {
    const node: ILookupCategory = {
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      subcategories: byCategory.get(category.id) ?? [],
    };
    (category.kind === CategoryKind.Income ? tree.income : tree.expense).push(node);
  }
  return tree;
}

export const computeVersion = (categories: ICategoryTree): string =>
  `lk_${createHash('sha256').update(JSON.stringify(categories)).digest('hex').slice(0, LOOKUP_VERSION_HASH_LENGTH)}`;

/** Cached active lookups; rebuilt after invalidation or when the safety TTL expires. */
export async function getCachedLookups(): Promise<ICachedLookups> {
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value;
  }
  const startedAt = generation;
  const categories = await buildCategoryTree();
  const value: ICachedLookups = { version: computeVersion(categories), categories };
  if (startedAt === generation) {
    entry = { value, expiresAt: Date.now() + LOOKUP_CACHE_TTL_MS };
  }
  return value;
}

/**
 * Called after every successful category/subcategory create, edit, deactivate or reactivate.
 * The cache is per process; other instances pick the change up within LOOKUP_CACHE_TTL_MS
 * (and clients revalidate by ETag, which is content-derived).
 */
export function invalidateCategoryLookups(): void {
  generation += 1;
  entry = null;
}
