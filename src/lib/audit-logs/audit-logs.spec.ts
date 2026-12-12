import { describe, expect, it } from 'vitest';

import { BUSINESS_AUDIT_ENTITY, BusinessAuditAction } from '../business/constants';
import { AUDIT_ENTITY_TYPE as CUSTOMER_AUDIT_ENTITY, CustomerAuditAction } from '../customers/constants';
import { DAY_CLOSING_AUDIT_ENTITY, DayClosingAuditAction } from '../day-closings/constants';
import { ITEM_AUDIT_ENTITY, ItemAuditAction } from '../items/constants';
import { CategoryAuditAction } from '../categories/constants';
import { DEVICE_AUDIT_ENTITY, DeviceAuditAction } from '../notifications/constants';
import { PAYMENT_METHOD_AUDIT_ENTITY, PaymentMethodAuditAction } from '../payment-methods/constants';
import { REPORT_AUDIT_ENTITY, ReportAuditAction } from '../reports/constants';
import { TransactionAuditAction } from '../transactions/constants';

import { toAuditLogDto } from './audit-log.service';
import { ACTION_CODES, ENTITY_TYPE_MATCH, SPEC_ACTION_OF } from './constants';
import { redact, splitChanges } from './sanitize';
import { parseAuditLogQuery } from './schemas';

const q = (query: string) => () => parseAuditLogQuery(new URLSearchParams(query));
const U = '0190a6f2-7f1e-7a3b-8c1d-2f3e4a5b6c7d';

describe('query validation', () => {
  it('applies defaults: page 1, limit 20, newest first', () => {
    expect(q('')()).toMatchObject({ page: 1, limit: 20, sortOrder: 'desc' });
  });
  it('accepts every documented filter', () => {
    const parsed = q(`entityType=payment_method&entityId=${U}&actorId=${U}&action=permissions_change&startDate=2026-01-01&endDate=2026-01-31&sortOrder=asc&page=2&limit=10`)();
    expect(parsed).toMatchObject({ entityType: 'payment_method', action: 'permissions_change', sortOrder: 'asc', page: 2, limit: 10 });
  });
  it.each([
    ['entityType', 'entityType=session'],
    ['action', 'action=transaction.updated'],
    ['entityId', 'entityId=nope'],
    ['actorId', 'actorId=1'],
    ['startDate', 'startDate=2026-02-30'],
    ['endDate', 'endDate=yesterday'],
    ['sortOrder', 'sortOrder=up'],
    ['limit', 'limit=101'],
    ['page', 'page=0'],
    ['range', 'startDate=2026-02-01&endDate=2026-01-01'],
  ])('rejects invalid %s with 422 VALIDATION_FAILED', (_name, query) => {
    try {
      q(query)();
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    }
  });
});

describe('action vocabulary', () => {
  it('maps each stored code to exactly one spec action', () => {
    expect(new Set(Object.values(ACTION_CODES).flat()).size).toBe(SPEC_ACTION_OF.size);
    expect(Object.values(ACTION_CODES).flat()).toHaveLength(SPEC_ACTION_OF.size);
  });
  it('covers the codes the modules write today', () => {
    expect(SPEC_ACTION_OF.get(TransactionAuditAction.Updated)).toBe('update');
    expect(SPEC_ACTION_OF.get(TransactionAuditAction.Cancelled)).toBe('cancel');
    expect(SPEC_ACTION_OF.get(TransactionAuditAction.RefundCreated)).toBe('refund');
    expect(SPEC_ACTION_OF.get(TransactionAuditAction.Exported)).toBe('export');
    expect(SPEC_ACTION_OF.get(ItemAuditAction.Deactivated)).toBe('deactivate');
    expect(SPEC_ACTION_OF.get('auth.login')).toBe('login');
  });
  it('maps every audit code the modules declare, so the action filter can find it', () => {
    const declared = [
      ...Object.values(TransactionAuditAction),
      ...Object.values(ItemAuditAction),
      ...Object.values(CategoryAuditAction),
      ...Object.values(CustomerAuditAction),
      ...Object.values(PaymentMethodAuditAction),
      ...Object.values(BusinessAuditAction),
      ...Object.values(DayClosingAuditAction),
      ...Object.values(DeviceAuditAction),
      ...Object.values(ReportAuditAction),
    ];
    const unmapped = declared.filter(code => !SPEC_ACTION_OF.has(code));
    expect(unmapped).toEqual([]);
  });
  it('lets the entityType filter find every entity type the modules write', () => {
    const written = [
      BUSINESS_AUDIT_ENTITY,
      CUSTOMER_AUDIT_ENTITY,
      DAY_CLOSING_AUDIT_ENTITY,
      DEVICE_AUDIT_ENTITY,
      ITEM_AUDIT_ENTITY,
      PAYMENT_METHOD_AUDIT_ENTITY,
    ];
    const filterable = new Set(Object.values(ENTITY_TYPE_MATCH).flatMap(match => match.entityTypes));
    expect(written.filter(entity => !filterable.has(entity))).toEqual([]);
    // Report exports carry entity "report" but are found through the export action list.
    expect(ENTITY_TYPE_MATCH.export.actions).toContain(ReportAuditAction.Exported);
    expect(REPORT_AUDIT_ENTITY).toBe('report');
  });
});

describe('sanitising', () => {
  it('redacts sensitive keys at any depth, leaving other values intact', () => {
    expect(redact({ a: 1, passwordHash: 'x', nested: { refreshToken: 'y', list: [{ secret: 'z', ok: 2 }] } })).toEqual({
      a: 1, passwordHash: '[REDACTED]', nested: { refreshToken: '[REDACTED]', list: [{ secret: '[REDACTED]', ok: 2 }] },
    });
  });
  it('splits changes into oldValue / newValue and redacts sensitive fields', () => {
    expect(splitChanges({ total: { old: '1500.00', new: '1800.00' }, passwordHash: { old: 'a', new: 'b' } })).toEqual({
      oldValue: { total: '1500.00', passwordHash: '[REDACTED]' },
      newValue: { total: '1800.00', passwordHash: '[REDACTED]' },
    });
  });
  it('returns nulls when a row has no field changes', () => {
    expect(splitChanges(null)).toEqual({ oldValue: null, newValue: null });
    expect(splitChanges({})).toEqual({ oldValue: null, newValue: null });
  });
});

describe('toAuditLogDto', () => {
  const row = {
    id: 'a1', userId: 'u1', action: 'transaction.updated', entityType: 'transaction', entityId: 't1',
    entityLabel: 'TXN-1', changes: { total: { old: '1500.00', new: '1800.00' } }, reason: 'typo',
    metadata: { token: 'abc', note: 'n' }, requestId: 'req_1', ipAddress: '1.2.3.4', userAgent: 'ua', platform: 'web',
    createdAt: new Date('2026-12-10T10:30:00Z'), user: { id: 'u1', name: 'Admin', email: 'a@x.test' },
  } as never;
  it('serialises the spec shape and keeps the stored code in `event`', () => {
    expect(toAuditLogDto(row)).toMatchObject({
      id: 'a1', entityType: 'transaction', entityId: 't1', action: 'update', event: 'transaction.updated',
      actor: { id: 'u1', name: 'Admin' }, oldValue: { total: '1500.00' }, newValue: { total: '1800.00' },
      reason: 'typo', metadata: { token: '[REDACTED]', note: 'n' }, createdAt: '2026-12-10T10:30:00.000Z',
    });
  });
  it('handles a deleted actor and session/unknown codes', () => {
    const dto = toAuditLogDto({ ...(row as object), user: null, entityType: 'session', action: 'mystery.thing' } as never);
    expect(dto).toMatchObject({ actor: null, entityType: 'auth', action: 'mystery.thing' });
  });
});
