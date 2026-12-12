import { and } from '@prisma/orm-postgres/orm-client';

import type { Models } from '@/prisma/contract';

import type { TCategoryRow, TSubcategoryRow } from '../categories/repository';
import { StatusFilter } from '../common/constants';
import {
  asFieldProxy,
  escapeLike,
  orderByColumn,
  type TCondition,
  type TOrmHost,
} from '../common/db-helpers';

import { NAME_CONFLICT_PROBE_LIMIT } from './constants';
import type { TItemListQuery } from './schemas';

type TNamedRef = Pick<Models.public_Category, 'id' | 'name'>;

/** Scalar columns only: the ORM's plain `first()` / `all()` rows carry no relations. */
export type TItemRow = Omit<Models.public_Item, 'category' | 'subcategory' | 'transactions'>;
export type TItemDetailRow = TItemRow & {
  readonly category: TNamedRef | null;
  readonly subcategory: TNamedRef | null;
};

const itemQuery = (host: TOrmHost) =>
  host.orm.public.Item.include('category', c => c.select('id', 'name')).include('subcategory', s =>
    s.select('id', 'name'),
  );

export const findItemDetail = (host: TOrmHost, id: string): Promise<TItemDetailRow | null> =>
  itemQuery(host).where({ id }).first();

/** Row lock for mutations; relations are re-read after the update. */
/** How many transactions reference the item (they keep it alive: deleting it is refused). */
export const countItemTransactions = async (host: TOrmHost, itemId: string): Promise<number> => {
  const { total } = await host.orm.public.Transaction.where({ itemId }).aggregate(aggregate => ({
    total: aggregate.count(),
  }));
  return total;
};

export const lockItem = (host: TOrmHost, id: string): Promise<TItemRow | null> =>
  host.orm.public.Item.where({ id }).forNoKeyUpdate().first();

export const findCategoryForUpdate = (host: TOrmHost, id: string): Promise<TCategoryRow | null> =>
  host.orm.public.Category.where({ id }).forNoKeyUpdate().first();

export const findSubcategoryForUpdate = (
  host: TOrmHost,
  id: string,
): Promise<TSubcategoryRow | null> =>
  host.orm.public.Subcategory.where({ id }).forNoKeyUpdate().first();

/** Another item with the same name, case-insensitive (all wildcards escaped). */
export async function findItemNameConflict(
  host: TOrmHost,
  name: string,
  excludeId?: string,
): Promise<TItemRow | null> {
  const rows = await host.orm.public.Item.where(i => i.name.ilike(escapeLike(name)))
    .limit(NAME_CONFLICT_PROBE_LIMIT)
    .all();
  return rows.find(row => row.id !== excludeId) ?? null;
}

const SORT_COLUMNS = {
  name: 'name',
  defaultPrice: 'defaultPrice',
  createdAt: 'createdAt',
} as const;

const buildWhere =
  (query: TItemListQuery) =>
  (row: object): TCondition => {
    const i = asFieldProxy(row);
    const conditions: TCondition[] = [];
    if (query.status !== StatusFilter.All) {
      conditions.push(i['status'].eq(query.status));
    }
    if (query.itemType) {
      conditions.push(i['itemType'].eq(query.itemType));
    }
    if (query.categoryId) {
      conditions.push(i['categoryId'].eq(query.categoryId));
    }
    if (query.subcategoryId) {
      conditions.push(i['subcategoryId'].eq(query.subcategoryId));
    }
    if (query.search) {
      conditions.push(i['name'].ilike(`%${escapeLike(query.search)}%`));
    }
    return and(...conditions);
  };

export async function listItemsPage(
  host: TOrmHost,
  query: TItemListQuery,
): Promise<{ rows: TItemDetailRow[]; total: number }> {
  const column = SORT_COLUMNS[query.sortBy];
  const where = buildWhere(query);
  const [rows, count] = await Promise.all([
    itemQuery(host)
      .where(where)
      .orderBy(orderByColumn(column, query.sortOrder))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit)
      .all(),
    host.orm.public.Item.where(where).aggregate(aggregate => ({ total: aggregate.count() })),
  ]);
  return { rows, total: count.total };
}
