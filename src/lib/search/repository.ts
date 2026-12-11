import { and, or } from '@prisma/orm-postgres/orm-client';

import { db } from '@/prisma/db';

import { EntityStatus } from '../common/constants';
import type { TCondition } from '../common/db-helpers';
import { DEFAULT_LIST_STATUSES } from '../transactions/constants';

import type { ISearchTerms } from './terms';

// Every query: filters and the LIMIT run in PostgreSQL, columns are an explicit allow-list
// (no row is fetched whole), and user text only ever reaches the database as a parameter.

/** `recordedById` is the own-scope restriction; null means the caller may see every row. */
export function searchTransactions(terms: ISearchTerms, limit: number, recordedById: string | null) {
  return db.orm.public.Transaction.select('id', 'referenceNo', 'type', 'total', 'occurredAt')
    .where(t => {
      const matches: TCondition[] = [t.referenceNo.ilike(terms.text)];
      if (terms.amount) {
        matches.push(t.total.eq(terms.amount));
      }
      if (terms.id) {
        matches.push(t.id.eq(terms.id));
      }
      const conditions: TCondition[] = [t.status.in([...DEFAULT_LIST_STATUSES]), or(...matches)];
      if (recordedById) {
        conditions.push(t.recordedById.eq(recordedById));
      }
      return and(...conditions);
    })
    .orderBy([t => t.occurredAt.desc(), t => t.id.desc()])
    .limit(limit)
    .all();
}

export function searchCustomers(terms: ISearchTerms, limit: number) {
  return db.orm.public.Customer.select('id', 'name', 'phone')
    .where(c => {
      const matches: TCondition[] = [c.name.ilike(terms.text), c.email.ilike(terms.text)];
      if (terms.phone) {
        matches.push(c.phone.ilike(terms.phone));
      }
      return and(c.status.eq(EntityStatus.Active), or(...matches));
    })
    .orderBy([c => c.name.asc(), c => c.id.asc()])
    .limit(limit)
    .all();
}

export function searchItems(terms: ISearchTerms, limit: number) {
  return db.orm.public.Item.select('id', 'name', 'itemType', 'defaultPrice')
    .where(i => and(i.status.eq(EntityStatus.Active), i.name.ilike(terms.text)))
    .orderBy([i => i.name.asc(), i => i.id.asc()])
    .limit(limit)
    .all();
}

/** Same visibility as USR-01 (all statuses). Only non-secret columns are selected. */
export function searchUsers(terms: ISearchTerms, limit: number) {
  return db.orm.public.User.select('id', 'name', 'username', 'email', 'phone', 'status')
    .include('role', r => r.select('id', 'name'))
    .where(u => {
      const matches: TCondition[] = [
        u.name.ilike(terms.text),
        u.username.ilike(terms.text),
        u.email.ilike(terms.text),
      ];
      if (terms.phone) {
        matches.push(u.phone.ilike(terms.phone));
      }
      return or(...matches);
    })
    .orderBy([u => u.name.asc(), u => u.id.asc()])
    .limit(limit)
    .all();
}
