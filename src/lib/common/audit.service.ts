import type { TOrmHost } from './db-helpers';

export interface IAuditContext {
  readonly actorId: string;
  readonly requestId: string;
  readonly ip: string | null;
  readonly platform: string | null;
  readonly userAgent: string | null;
}

export interface IFieldChange {
  readonly old: unknown;
  readonly new: unknown;
}

export interface IAuditEntry {
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly entityLabel: string | null;
  readonly changes?: Record<string, IFieldChange> | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly reason?: string | null;
}

type TAuditCreateInput = Parameters<TOrmHost['orm']['public']['AuditLog']['create']>[0];

/**
 * Appends an audit row. Audit rows are append-only: this module exposes no update or delete.
 * Pass the transaction client of the operation being described so both commit together.
 */
export async function recordAudit(
  host: TOrmHost,
  context: IAuditContext,
  entry: IAuditEntry,
): Promise<void> {
  await host.orm.public.AuditLog.create({
    userId: context.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    entityLabel: entry.entityLabel,
    changes: (entry.changes ?? null) as TAuditCreateInput['changes'],
    metadata: (entry.metadata ?? null) as TAuditCreateInput['metadata'],
    reason: entry.reason ?? null,
    requestId: context.requestId,
    platform: context.platform,
    ipAddress: context.ip,
    userAgent: context.userAgent,
  });
}

/** Field-level old -> new diff over the keys whose string value changed. */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, IFieldChange> {
  const changes: Record<string, IFieldChange> = {};
  for (const name of Object.keys(after)) {
    const previous = before[name] ?? null;
    const next = after[name] ?? null;
    if (String(previous) !== String(next)) {
      changes[name] = { old: previous, new: next };
    }
  }
  return changes;
}
