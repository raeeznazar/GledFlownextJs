import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  countUsage: vi.fn(),
  findCodeConflict: vi.fn(),
  findNameConflict: vi.fn(),
  listPaymentMethodsPage: vi.fn(),
  lockPaymentMethod: vi.fn(),
}));
const store = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));

vi.mock('@/prisma/db', () => {
  const host = {
    orm: {
      public: { PaymentMethod: { create: store.create, where: () => ({ update: store.update }) } },
    },
  };
  return { db: { ...host, transaction: (work: (tx: typeof host) => unknown) => work(host) } };
});
vi.mock('./repository', () => repo);
vi.mock('../common/audit.service', () => audit);

import type { IAuditContext } from '../common/audit.service';

import {
  PaymentMethodAuditAction,
  PaymentMethodErrorCode,
  PaymentMethodUniqueIndex,
} from './constants';
import {
  createPaymentMethod,
  deactivatePaymentMethod,
  listPaymentMethods,
  reactivatePaymentMethod,
  updatePaymentMethod,
} from './payment-method.service';

const context: IAuditContext = {
  actorId: 'user-a',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const at = new Date('2026-12-10T10:00:00.000Z');
const row = {
  id: 'pm-1',
  name: 'Cash',
  code: 'cash',
  description: null,
  sortOrder: 1,
  status: 'active',
  createdAt: at,
  updatedAt: at,
};

beforeEach(() => {
  vi.clearAllMocks();
  repo.countUsage.mockResolvedValue(new Map([['pm-1', 3]]));
  repo.findCodeConflict.mockResolvedValue(null);
  repo.findNameConflict.mockResolvedValue(null);
});

describe('listPaymentMethods', () => {
  it('maps rows with usage counts and paginates', async () => {
    repo.listPaymentMethodsPage.mockResolvedValue({ rows: [row], total: 1 });
    const { items, meta } = await listPaymentMethods({
      page: 1,
      limit: 20,
      status: 'all',
      sortBy: 'sortOrder',
      sortOrder: 'asc',
    } as never);
    expect(items[0]).toMatchObject({ id: 'pm-1', isActive: true, usageCount: 3 });
    expect(meta).toMatchObject({ page: 1, total: 1 });
  });
});

describe('createPaymentMethod', () => {
  const input = { name: 'UPI', code: 'upi' };

  it('creates an active method and audits it', async () => {
    store.create.mockResolvedValue({ ...row, name: 'UPI', code: 'upi' });
    const dto = await createPaymentMethod(context, input);
    expect(dto).toMatchObject({ code: 'upi', isActive: true, usageCount: 0 });
    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active', sortOrder: 0, description: null }),
    );
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({ action: PaymentMethodAuditAction.Created }),
    );
  });

  it('rejects a duplicate code before writing', async () => {
    repo.findCodeConflict.mockResolvedValue(row);
    await expect(createPaymentMethod(context, input)).rejects.toMatchObject({
      status: 409,
      code: PaymentMethodErrorCode.DuplicateCode,
    });
    expect(store.create).not.toHaveBeenCalled();
  });

  it('rejects a duplicate name before writing', async () => {
    repo.findNameConflict.mockResolvedValue(row);
    await expect(createPaymentMethod(context, input)).rejects.toMatchObject({
      code: PaymentMethodErrorCode.DuplicateName,
    });
    expect(store.create).not.toHaveBeenCalled();
  });

  it('maps a lost unique-index race to the documented 409', async () => {
    store.create.mockRejectedValue(
      Object.assign(new Error('duplicate key value violates unique constraint'), {
        code: '23505',
        constraint: PaymentMethodUniqueIndex.Code,
      }),
    );
    await expect(createPaymentMethod(context, input)).rejects.toMatchObject({
      status: 409,
      code: PaymentMethodErrorCode.DuplicateCode,
    });
  });
});

describe('updatePaymentMethod', () => {
  it('404s when the method does not exist', async () => {
    repo.lockPaymentMethod.mockResolvedValue(null);
    await expect(updatePaymentMethod(context, 'pm-x', { name: 'New' })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('writes nothing when no field changed', async () => {
    repo.lockPaymentMethod.mockResolvedValue(row);
    await updatePaymentMethod(context, 'pm-1', { name: 'Cash', sortOrder: 1 });
    expect(store.update).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('skips the name probe for a case-only rename of the same row', async () => {
    repo.lockPaymentMethod.mockResolvedValue(row);
    store.update.mockResolvedValue({ ...row, name: 'CASH' });
    await updatePaymentMethod(context, 'pm-1', { name: 'CASH' });
    expect(repo.findNameConflict).not.toHaveBeenCalled();
    expect(store.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'CASH' }));
  });

  it('rejects a rename onto another method name', async () => {
    repo.lockPaymentMethod.mockResolvedValue(row);
    repo.findNameConflict.mockResolvedValue({ ...row, id: 'pm-2' });
    await expect(updatePaymentMethod(context, 'pm-1', { name: 'Card' })).rejects.toMatchObject({
      code: PaymentMethodErrorCode.DuplicateName,
    });
  });

  it('audits only the changed fields', async () => {
    repo.lockPaymentMethod.mockResolvedValue(row);
    store.update.mockResolvedValue({ ...row, sortOrder: 5 });
    await updatePaymentMethod(context, 'pm-1', { sortOrder: 5 });
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({ changes: { sortOrder: { old: 1, new: 5 } } }),
    );
  });
});

describe('deactivate / reactivate', () => {
  it('deactivates an active method', async () => {
    repo.lockPaymentMethod.mockResolvedValue(row);
    store.update.mockResolvedValue({ ...row, status: 'inactive', updatedAt: at });
    await expect(deactivatePaymentMethod(context, 'pm-1')).resolves.toEqual({
      id: 'pm-1',
      isActive: false,
      deactivatedAt: at.toISOString(),
    });
  });

  it('rejects deactivating an already inactive method', async () => {
    repo.lockPaymentMethod.mockResolvedValue({ ...row, status: 'inactive' });
    await expect(deactivatePaymentMethod(context, 'pm-1')).rejects.toMatchObject({
      code: PaymentMethodErrorCode.AlreadyInactive,
    });
  });

  it('reactivates an inactive method', async () => {
    repo.lockPaymentMethod.mockResolvedValue({ ...row, status: 'inactive' });
    store.update.mockResolvedValue({ ...row, updatedAt: at });
    await expect(reactivatePaymentMethod(context, 'pm-1')).resolves.toMatchObject({
      isActive: true,
    });
  });

  it('rejects reactivating an already active method', async () => {
    repo.lockPaymentMethod.mockResolvedValue(row);
    await expect(reactivatePaymentMethod(context, 'pm-1')).rejects.toMatchObject({
      code: PaymentMethodErrorCode.AlreadyActive,
    });
  });

  it('404s for an unknown id', async () => {
    repo.lockPaymentMethod.mockResolvedValue(null);
    await expect(reactivatePaymentMethod(context, 'pm-x')).rejects.toMatchObject({ status: 404 });
  });
});
