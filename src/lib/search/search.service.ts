import { resolveAccess } from '../transactions/scope.service';
import { toZonedIso } from '../transactions/date-range';
import { formatMoney } from '../transactions/money';

import {
  CustomerPermission,
  ItemPermission,
  USER_MANAGE_PERMISSION,
} from './constants';
import {
  searchCustomers,
  searchItems,
  searchTransactions,
  searchUsers,
} from './repository';
import { buildSearchTerms } from './terms';
import type { ISearchResults } from './types';

export interface ISearchActor {
  readonly userId: string;
  readonly permissions: readonly string[];
  readonly timeZone: string;
}

const EMPTY: Promise<undefined> = Promise.resolve(undefined);

/**
 * Searches only the groups the caller may read; a group without permission is neither
 * queried nor present in the result. Transactions honour the per-type access grants
 * (`transaction:*` for income/refund, `expense:*` for expense) and own-vs-all scope server-side.
 */
export async function globalSearch(
  actor: ISearchActor,
  query: string,
  limit: number,
): Promise<ISearchResults> {
  const terms = buildSearchTerms(query);
  const { permissions } = actor;
  const grants = resolveAccess(permissions, actor.userId);

  const [transactions, customers, items, users] = await Promise.all([
    grants.length > 0 ? searchTransactions(terms, limit, grants) : EMPTY,
    permissions.includes(CustomerPermission.View) ? searchCustomers(terms, limit) : EMPTY,
    permissions.includes(ItemPermission.View) ? searchItems(terms, limit) : EMPTY,
    permissions.includes(USER_MANAGE_PERMISSION) ? searchUsers(terms, limit) : EMPTY,
  ]);

  return {
    ...(transactions && {
      transactions: transactions.map(row => ({
        id: row.id,
        referenceNo: row.referenceNo,
        type: row.type,
        total: formatMoney(row.total),
        occurredAt: toZonedIso(row.occurredAt, actor.timeZone),
      })),
    }),
    ...(customers && {
      customers: customers.map(row => ({ id: row.id, name: row.name, phone: row.phone })),
    }),
    ...(items && {
      items: items.map(row => ({
        id: row.id,
        name: row.name,
        type: row.itemType,
        defaultPrice: formatMoney(row.defaultPrice),
      })),
    }),
    ...(users && {
      users: users.map(row => ({
        id: row.id,
        name: row.name,
        username: row.username,
        email: row.email,
        phone: row.phone,
        status: row.status,
        role: row.role ? { id: row.role.id, name: row.role.name } : null,
      })),
    }),
  };
}
