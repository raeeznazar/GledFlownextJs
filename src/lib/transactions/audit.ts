import { recordAudit, type IAuditContext, type IAuditEntry } from '../common/audit.service';
import type { TOrmHost } from '../common/db-helpers';

const ENTITY_TYPE = 'transaction';

/** Appends a transaction-entity audit row (shared audit table, see common/audit.service). */
export async function recordTransactionAudit(
  host: TOrmHost,
  context: IAuditContext,
  entry: Omit<IAuditEntry, 'entityType'>,
): Promise<void> {
  await recordAudit(host, context, { ...entry, entityType: ENTITY_TYPE });
}
