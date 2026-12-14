import {
  recordAudit,
  type IAuditContext,
  type IFieldChange,
} from "../common/audit.service";
import type { TOrmHost } from "../common/db-helpers";

import { AUDIT_ENTITY_TYPE } from "./constants";

export interface ICustomerAuditEntry {
  readonly action: string;
  readonly entityId: string;
  readonly entityLabel: string;
  readonly changes?: Record<string, IFieldChange> | null;
  readonly metadata?: Record<string, unknown> | null;
}

/** Appends an audit_logs row inside the mutation's transaction (shared audit table). */
export async function recordCustomerAudit(
  host: TOrmHost,
  context: IAuditContext,
  entry: ICustomerAuditEntry,
): Promise<void> {
  await recordAudit(host, context, { ...entry, entityType: AUDIT_ENTITY_TYPE });
}

/** Contact fields and free text are personal data: audit rows record only that they changed. */
export const REDACTED_FIELDS = ["phone", "email", "notes"] as const;
export type TRedactedField = (typeof REDACTED_FIELDS)[number];

export const REDACTED_OLD = "[redacted]";
export const MARK_SET = "[set]";
export const MARK_CHANGED = "[changed]";
export const MARK_CLEARED = "[cleared]";

const isRedacted = (field: string): field is TRedactedField =>
  (REDACTED_FIELDS as readonly string[]).includes(field);

/**
 * One field's audit change. name is recorded verbatim; phone/email/notes never carry their
 * values, only whether a value existed before and whether one exists now.
 */
export function auditChange(
  field: string,
  before: string | null,
  after: string | null,
): IFieldChange {
  if (!isRedacted(field)) {
    return { old: before, new: after };
  }
  return {
    old: before === null ? null : REDACTED_OLD,
    new:
      after === null ? MARK_CLEARED : before === null ? MARK_SET : MARK_CHANGED,
  };
}
