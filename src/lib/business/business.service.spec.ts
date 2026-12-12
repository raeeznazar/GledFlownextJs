import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  first: vi.fn(),
  update: vi.fn(),
  lockedFirst: vi.fn(),
  closingFirst: vi.fn(),
}));
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));

vi.mock('@/prisma/db', () => {
  const settings = {
    first: store.first,
    forNoKeyUpdate: () => ({ first: store.lockedFirst }),
    forUpdate: () => ({ first: store.lockedFirst }),
    where: () => ({ update: store.update }),
  };
  const host = {
    orm: { public: { BusinessSettings: settings, DayClosing: { first: store.closingFirst } } },
  };
  return { db: { ...host, transaction: (work: (tx: typeof host) => unknown) => work(host) } };
});
vi.mock('../common/audit.service', () => audit);

import type { IAuditContext } from '../common/audit.service';

import { getBusiness, setupBusiness, updateBusiness } from './business.service';
import { BusinessAuditAction, BusinessErrorCode } from './constants';

const context: IAuditContext = {
  actorId: 'user-a',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const at = new Date('2026-12-10T10:00:00.000Z');
const row = {
  id: 'biz-1',
  name: 'Old Name',
  businessType: 'retail',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  setupCompleted: false,
  logoUrl: null,
  createdAt: at,
  updatedAt: at,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getBusiness', () => {
  it('returns the singleton profile', async () => {
    store.first.mockResolvedValue(row);
    await expect(getBusiness()).resolves.toMatchObject({ id: 'biz-1', name: 'Old Name' });
  });

  it('fails with 500 BUSINESS_SETTINGS_MISSING when the row does not exist', async () => {
    store.first.mockResolvedValue(null);
    await expect(getBusiness()).rejects.toMatchObject({
      status: 500,
      code: BusinessErrorCode.SettingsMissing,
    });
  });
});

describe('updateBusiness', () => {
  it('refuses a timezone change once a day has been closed', async () => {
    store.lockedFirst.mockResolvedValue(row);
    store.closingFirst.mockResolvedValue({ id: 'dc-1' });
    await expect(updateBusiness(context, { timezone: 'UTC' })).rejects.toMatchObject({
      status: 409,
      code: BusinessErrorCode.TimezoneLocked,
    });
    expect(store.update).not.toHaveBeenCalled();
  });

  it('writes only the changed fields and audits old/new values', async () => {
    store.lockedFirst.mockResolvedValue(row);
    store.update.mockResolvedValue({ ...row, name: 'New Name' });
    await updateBusiness(context, { name: 'New Name', currency: 'INR' });
    expect(store.update).toHaveBeenCalledWith({ name: 'New Name' });
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({
        action: BusinessAuditAction.Updated,
        changes: { name: { old: 'Old Name', new: 'New Name' } },
      }),
    );
  });

  it('does not write or audit when nothing changed', async () => {
    store.lockedFirst.mockResolvedValue(row);
    const result = await updateBusiness(context, { name: 'Old Name' });
    expect(result).toMatchObject({ id: 'biz-1', name: 'Old Name' });
    expect(store.update).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('fails with BUSINESS_SETTINGS_MISSING when the row does not exist', async () => {
    store.lockedFirst.mockResolvedValue(null);
    await expect(updateBusiness(context, { name: 'X Name' })).rejects.toMatchObject({
      code: BusinessErrorCode.SettingsMissing,
    });
  });
});

describe('setupBusiness', () => {
  const input = {
    name: 'New Name',
    businessType: 'cafe',
    currency: 'USD',
    timezone: 'America/New_York',
  };

  it('completes setup, returns the profile and audits the changed fields', async () => {
    store.lockedFirst.mockResolvedValue(row);
    store.update.mockResolvedValue({ ...row, ...input, setupCompleted: true });
    const result = await setupBusiness(context, input);
    expect(result).toEqual({ setupCompleted: true, business: input });
    expect(store.update).toHaveBeenCalledWith({ ...input, setupCompleted: true });
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({
        action: BusinessAuditAction.SetupCompleted,
        changes: expect.objectContaining({ setupCompleted: { old: false, new: true } }),
      }),
    );
  });

  it('rejects a second setup with 409 BUSINESS_ALREADY_SETUP and writes nothing', async () => {
    store.lockedFirst.mockResolvedValue({ ...row, setupCompleted: true });
    await expect(setupBusiness(context, input)).rejects.toMatchObject({
      status: 409,
      code: BusinessErrorCode.AlreadySetup,
    });
    expect(store.update).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });
});
