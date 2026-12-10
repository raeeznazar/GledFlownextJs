import { recordAudit, type IAuditContext, type IFieldChange } from '../common/audit.service';
import type { TOrmHost } from '../common/db-helpers';

import type { AuditEntityType } from './constants';

export interface ICategoryAuditEntry {
  readonly action: string;
  readonly entityType: (typeof AuditEntityType)[keyof typeof AuditEntityType];
  readonly entityId: string;
  readonly entityLabel: string;
  readonly changes?: Record<string, IFieldChange> | null;
  readonly metadata?: Record<string, unknown> | null;
}

/**
 * Appends an audit_logs row (actor, action, entity, old/new values, request id, timestamp).
 * Pass the transaction client of the mutation so the audit row commits with the change.
 */
export async function recordCategoryAudit(
  host: TOrmHost,
  context: IAuditContext,
  entry: ICategoryAuditEntry,
): Promise<void> {
  await recordAudit(host, context, entry);
}
