import { and, or } from '@prisma/orm-postgres/orm-client';

import { asFieldProxy, orderByColumn, type TCondition, type TOrmHost } from '../common/db-helpers';
import { addDays, parseYmd, startOfZonedDay } from '../transactions/date-range';

import { ACTION_CODES, ENTITY_TYPE_MATCH } from './constants';
import type { TAuditLogQuery } from './schemas';

const buildWhere =
  (query: TAuditLogQuery, timeZone: string) =>
  (row: object): TCondition => {
    const a = asFieldProxy(row);
    const conditions: TCondition[] = [];
    if (query.entityType) {
      const match = ENTITY_TYPE_MATCH[query.entityType];
      const options: TCondition[] = [];
      if (match.entityTypes.length > 0) {
        options.push(a['entityType'].in(match.entityTypes));
      }
      if (match.actions) {
        options.push(a['action'].in(match.actions));
      }
      // Prefix is a code constant, but the escape keeps the LIKE literal regardless.
      if (match.actionPrefix) {
        const escaped = match.actionPrefix.replace(/[\\%_]/g, m => `\\${m}`);
        options.push(a['action'].ilike(`${escaped}%`));
      }
      conditions.push(options.length === 1 ? (options[0] as TCondition) : or(...options));
    }
    if (query.entityId) {
      conditions.push(a['entityId'].eq(query.entityId));
    }
    if (query.actorId) {
      conditions.push(a['userId'].eq(query.actorId));
    }
    if (query.action) {
      conditions.push(a['action'].in(ACTION_CODES[query.action]));
    }
    if (query.startDate) {
      conditions.push(a['createdAt'].gte(startOfZonedDay(parseYmd(query.startDate), timeZone)));
    }
    if (query.endDate) {
      // Inclusive end day in the business timezone: strictly before the next local midnight.
      const nextDay = addDays(parseYmd(query.endDate), 1);
      conditions.push(a['createdAt'].lt(startOfZonedDay(nextDay, timeZone)));
    }
    return and(...conditions);
  };

const auditQuery = (host: TOrmHost) =>
  host.orm.public.AuditLog.include('user', user => user.select('id', 'name', 'email'));

export type TAuditRow = Awaited<ReturnType<ReturnType<typeof auditQuery>['all']>>[number];

/** One page (database LIMIT/OFFSET, actor joined in the same query) plus the matching total. */
export async function listAuditPage(
  host: TOrmHost,
  query: TAuditLogQuery,
  timeZone: string,
): Promise<{ rows: TAuditRow[]; total: number }> {
  const where = buildWhere(query, timeZone);
  const [rows, count] = await Promise.all([
    auditQuery(host)
      .where(where)
      .orderBy(orderByColumn('createdAt', query.sortOrder))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit)
      .all(),
    host.orm.public.AuditLog.where(where).aggregate(aggregate => ({ total: aggregate.count() })),
  ]);
  return { rows, total: count.total };
}
