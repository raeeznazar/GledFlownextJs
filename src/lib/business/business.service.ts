import { db } from '@/prisma/db';

import { recordAudit, type IAuditContext } from '../common/audit.service';
import { invalidatingSummaries } from '../dashboard/summary-cache';

import { BUSINESS_AUDIT_ENTITY, BusinessAuditAction } from './constants';
import { alreadySetup, settingsMissing, timezoneLocked } from './errors';
import { toBusinessJson, toBusinessUpdateJson } from './mapper';
import type { TBusinessSetup, TBusinessUpdate } from './schemas';

const PROFILE_FIELDS = ['name', 'businessType', 'currency', 'timezone'] as const;

/** BIZ-01 — the singleton row; never created here, never selected by a client-supplied id. */
export async function getBusiness(): Promise<ReturnType<typeof toBusinessJson>> {
  const row = await db.orm.public.BusinessSettings.first();
  if (!row) {
    throw settingsMissing();
  }
  return toBusinessJson(row);
}

/**
 * BIZ-02 — partial update of the singleton. Only the profile columns change: transactions carry
 * no currency snapshot, users and permissions are untouched. The audit row commits with it.
 */
function updateBusinessCommitted(audit: IAuditContext, input: TBusinessUpdate) {
  return db.transaction(async tx => {
    const current = await tx.orm.public.BusinessSettings.forNoKeyUpdate().first();
    if (!current) {
      throw settingsMissing();
    }
    const changes: Record<string, { old: unknown; new: unknown }> = {};
    const patch: Partial<Record<(typeof PROFILE_FIELDS)[number], string>> = {};
    for (const field of PROFILE_FIELDS) {
      const value = input[field];
      if (value !== undefined && value !== current[field]) {
        patch[field] = value;
        changes[field] = { old: current[field], new: value };
      }
    }
    if (Object.keys(patch).length === 0) {
      return toBusinessUpdateJson(current); // nothing changed: no write, no audit row
    }
    if (patch.timezone !== undefined && (await tx.orm.public.DayClosing.first())) {
      // The day-closing guard resolves business days in the current timezone (see guard.ts).
      throw timezoneLocked();
    }
    const saved = await tx.orm.public.BusinessSettings.where({ id: current.id }).update(patch);
    if (!saved) {
      throw settingsMissing();
    }
    await recordAudit(tx, audit, {
      action: BusinessAuditAction.Updated,
      entityType: BUSINESS_AUDIT_ENTITY,
      entityId: saved.id,
      entityLabel: saved.name,
      changes,
    });
    return toBusinessUpdateJson(saved);
  });
}

/**
 * BIZ-03 — one-time setup. Deployments are seeded and normal use never depends on this call;
 * it exists for a controlled first configuration. The row lock makes two concurrent setups
 * serialize, so exactly one wins and the other gets 409. No categories, items or payment
 * methods are created: none are configured as defaults for this deployment.
 */
function setupBusinessCommitted(audit: IAuditContext, input: TBusinessSetup) {
  return db.transaction(async tx => {
    const current = await tx.orm.public.BusinessSettings.forUpdate().first();
    if (!current) {
      throw settingsMissing();
    }
    if (current.setupCompleted) {
      throw alreadySetup();
    }
    const saved = await tx.orm.public.BusinessSettings.where({ id: current.id }).update({
      name: input.name,
      businessType: input.businessType,
      currency: input.currency,
      timezone: input.timezone,
      setupCompleted: true,
    });
    if (!saved) {
      throw settingsMissing();
    }
    const changes: Record<string, { old: unknown; new: unknown }> = {
      setupCompleted: { old: false, new: true },
    };
    for (const field of PROFILE_FIELDS) {
      if (current[field] !== saved[field]) {
        changes[field] = { old: current[field], new: saved[field] };
      }
    }
    await recordAudit(tx, audit, {
      action: BusinessAuditAction.SetupCompleted,
      entityType: BUSINESS_AUDIT_ENTITY,
      entityId: saved.id,
      entityLabel: saved.name,
      changes,
    });
    return {
      setupCompleted: true,
      business: {
        name: saved.name,
        businessType: saved.businessType,
        currency: saved.currency,
        timezone: saved.timezone,
      },
    };
  });
}

export const updateBusiness = invalidatingSummaries(updateBusinessCommitted);

export const setupBusiness = invalidatingSummaries(setupBusinessCommitted);
