import { db } from '@/prisma/db';

import { paginate, type IPageMeta } from '../common/pagination';

import { SPEC_ACTION_OF, SPEC_ENTITY_OF } from './constants';
import { listAuditPage, type TAuditRow } from './repository';
import { redact, splitChanges } from './sanitize';
import type { TAuditLogQuery } from './schemas';

export interface IAuditLogDto {
  readonly id: string;
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly entityLabel: string | null;
  /** Spec vocabulary (`update`, `cancel`, ...); the raw code when no spec value covers it. */
  readonly action: string;
  /** The code actually stored (`transaction.updated`). */
  readonly event: string;
  readonly actor: {
    readonly id: string;
    readonly name: string;
    readonly email: string | null;
  } | null;
  readonly oldValue: Record<string, unknown> | null;
  readonly newValue: Record<string, unknown> | null;
  readonly reason: string | null;
  readonly metadata: unknown;
  readonly requestId: string | null;
  readonly client: {
    readonly ipAddress: string | null;
    readonly userAgent: string | null;
    readonly platform: string | null;
  };
  readonly createdAt: string;
}

export function toAuditLogDto(row: TAuditRow): IAuditLogDto {
  const { oldValue, newValue } = splitChanges(row.changes);
  const actor = row.user;
  return {
    id: row.id,
    entityType: row.entityType === null ? null : (SPEC_ENTITY_OF[row.entityType] ?? row.entityType),
    entityId: row.entityId,
    entityLabel: row.entityLabel,
    action: SPEC_ACTION_OF.get(row.action) ?? row.action,
    event: row.action,
    actor: actor ? { id: actor.id, name: actor.name, email: actor.email } : null,
    oldValue,
    newValue,
    reason: row.reason,
    metadata: row.metadata === null ? null : redact(row.metadata),
    requestId: row.requestId,
    client: { ipAddress: row.ipAddress, userAgent: row.userAgent, platform: row.platform },
    createdAt: row.createdAt.toISOString(),
  };
}

/** AUD-01. Read-only: this module never writes, updates or deletes audit rows. */
export function listAuditLogs(
  query: TAuditLogQuery,
  timeZone: string,
): Promise<{ items: IAuditLogDto[]; meta: IPageMeta }> {
  return paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy: 'createdAt',
      sortOrder: query.sortOrder,
      appliedFilters: {
        entityType: query.entityType ?? null,
        entityId: query.entityId ?? null,
        actorId: query.actorId ?? null,
        action: query.action ?? null,
        startDate: query.startDate ?? null,
        endDate: query.endDate ?? null,
      },
    },
    async () => {
      const { rows, total } = await listAuditPage(db, query, timeZone);
      return { items: rows.map(toAuditLogDto), total };
    },
  );
}
