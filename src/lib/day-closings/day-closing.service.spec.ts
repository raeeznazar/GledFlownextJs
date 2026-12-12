import { beforeEach, describe, expect, it, vi } from 'vitest';

const orm = vi.hoisted(() => {
  const closingChain = { first: vi.fn() };
  const chain = {
    include: () => chain,
    where: () => ({ first: closingChain.first }),
  };
  return {
    closingFirst: closingChain.first,
    closingQuery: chain,
    existingClosing: vi.fn(),
    createClosing: vi.fn(),
    createTotals: vi.fn(),
    allMethods: vi.fn(),
    settingsFirst: vi.fn(),
  };
});
const collection = vi.hoisted(() => ({ getCollection: vi.fn() }));
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
const guard = vi.hoisted(() => ({ lockBusinessDay: vi.fn() }));

vi.mock('@/prisma/db', () => {
  const host = {
    orm: {
      public: {
        DayClosing: {
          ...orm.closingQuery,
          where: (condition: unknown) =>
            typeof condition === 'function'
              ? orm.closingQuery.where()
              : { first: orm.existingClosing },
          create: orm.createClosing,
        },
        DayClosingPaymentMethodTotal: { createAndCount: orm.createTotals },
        PaymentMethod: { all: orm.allMethods },
        BusinessSettings: { first: orm.settingsFirst },
      },
    },
  };
  return { db: { ...host, transaction: (work: (tx: typeof host) => unknown) => work(host) } };
});
vi.mock('../analytics/collection', () => collection);
vi.mock('../common/audit.service', () => audit);
vi.mock('./guard', () => ({ lockBusinessDay: guard.lockBusinessDay }));

import type { IAuditContext } from '../common/audit.service';
import { toDecimal } from '../transactions/money';

import { DayClosingAuditAction, DayClosingErrorCode } from './constants';
import { closeDay, getDay } from './day-closing.service';

const actor = { userId: 'user-a', timeZone: 'Asia/Kolkata' };
const context: IAuditContext = {
  actorId: 'user-a',
  requestId: 'req_1',
  ip: null,
  platform: null,
  userAgent: null,
};
const now = new Date('2026-12-11T06:00:00.000Z');
const cash = { id: 'pm-cash', name: 'Cash', code: 'cash', status: 'active' };
const upi = { id: 'pm-upi', name: 'UPI', code: 'upi', status: 'active' };

const closedRow = {
  id: 'dc-1',
  closingDate: '2026-12-10',
  businessTimezone: 'Asia/Kolkata',
  expectedCash: '100.00',
  actualCash: '100.00',
  cashVariance: '0.00',
  varianceReason: null,
  closedAt: now,
  closedBy: { id: 'user-a', name: 'Alice' },
  methodTotals: [
    {
      paymentMethodId: 'pm-cash',
      paymentMethodName: 'Cash',
      expectedAmount: '100.00',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  orm.existingClosing.mockResolvedValue(null);
  orm.allMethods.mockResolvedValue([cash, upi]);
  orm.settingsFirst.mockResolvedValue({ currency: 'INR' });
  orm.createClosing.mockResolvedValue({ id: 'dc-1' });
  orm.closingFirst.mockResolvedValue(closedRow);
  collection.getCollection.mockResolvedValue({
    total: toDecimal('130.00'),
    byPaymentMethod: [
      { id: 'pm-cash', name: 'Cash', amount: toDecimal('100.00') },
      { id: 'pm-upi', name: 'UPI', amount: toDecimal('30.00') },
    ],
  });
});

describe('closeDay', () => {
  it('rejects a future business date before touching the database', async () => {
    await expect(
      closeDay(actor, context, { closingDate: '2026-12-12', actualCash: '100.00' }, now),
    ).rejects.toMatchObject({ status: 422 });
    expect(orm.createClosing).not.toHaveBeenCalled();
  });

  it('rejects a day that is already closed with 409 DAY_ALREADY_CLOSED', async () => {
    orm.existingClosing.mockResolvedValue({ id: 'dc-0' });
    await expect(
      closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '100.00' }, now),
    ).rejects.toMatchObject({ status: 409, code: DayClosingErrorCode.DayAlreadyClosed });
    expect(orm.createClosing).not.toHaveBeenCalled();
  });

  it('requires a reason when counted cash differs from expected cash', async () => {
    await expect(
      closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '90.00' }, now),
    ).rejects.toMatchObject({ status: 422, code: DayClosingErrorCode.VarianceReasonRequired });
    expect(orm.createClosing).not.toHaveBeenCalled();
  });

  it('computes expected cash on the server and stores the variance with its reason', async () => {
    await closeDay(
      actor,
      context,
      { closingDate: '2026-12-10', actualCash: '95.50', varianceReason: ' short change ' },
      now,
    );
    expect(orm.createClosing).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedCash: '100.00',
        actualCash: '95.50',
        cashVariance: '-4.50',
        varianceReason: 'short change',
        closedById: 'user-a',
      }),
    );
  });

  it('snapshots one total per payment method', async () => {
    await closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '100.00' }, now);
    expect(orm.createTotals).toHaveBeenCalledTimes(1);
    const rows = orm.createTotals.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual(
      expect.objectContaining({ paymentMethodId: 'pm-upi', expectedAmount: '30.00' }),
    );
  });

  it('takes the exclusive day lock before reading or writing', async () => {
    await closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '100.00' }, now);
    expect(guard.lockBusinessDay).toHaveBeenCalledWith(
      expect.anything(),
      '2026-12-10',
      'exclusive',
    );
    expect(guard.lockBusinessDay.mock.invocationCallOrder[0]).toBeLessThan(
      orm.createClosing.mock.invocationCallOrder[0] as number,
    );
  });

  it('fails with 500 BUSINESS_SETTINGS_MISSING instead of defaulting the currency', async () => {
    orm.settingsFirst.mockResolvedValue(null);
    await expect(
      closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '100.00' }, now),
    ).rejects.toMatchObject({ status: 500, code: 'BUSINESS_SETTINGS_MISSING' });
  });

  it('reports a conflict when the saved closing cannot be read back', async () => {
    orm.closingFirst.mockResolvedValue(null);
    await expect(
      closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '100.00' }, now),
    ).rejects.toMatchObject({ status: 409, code: DayClosingErrorCode.DayClosingConflict });
  });

  it('drops a reason when there is no variance and audits the closing', async () => {
    await closeDay(
      actor,
      context,
      { closingDate: '2026-12-10', actualCash: '100.00', varianceReason: 'n/a' },
      now,
    );
    expect(orm.createClosing).toHaveBeenCalledWith(
      expect.objectContaining({ cashVariance: '0.00', varianceReason: null }),
    );
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      context,
      expect.objectContaining({ action: DayClosingAuditAction.Closed, entityId: 'dc-1' }),
    );
  });
});

describe('closeDay cash lookup', () => {
  it('finds expected cash by code after the method is renamed', async () => {
    orm.allMethods.mockResolvedValue([{ ...cash, name: 'Cash in hand' }, upi]);
    await closeDay(actor, context, { closingDate: '2026-12-10', actualCash: '100.00' }, now);
    expect(orm.createClosing).toHaveBeenCalledWith(
      expect.objectContaining({ expectedCash: '100.00', cashVariance: '0.00' }),
    );
  });
});

describe('getDay', () => {
  it('rejects a malformed date with 400 INVALID_DATE', async () => {
    await expect(getDay(actor, '2026-13-40', now)).rejects.toMatchObject({
      status: 400,
      code: DayClosingErrorCode.InvalidDate,
    });
  });

  it('rejects a future date', async () => {
    await expect(getDay(actor, '2026-12-12', now)).rejects.toMatchObject({ status: 400 });
  });

  it('returns the stored snapshot for a closed day without recalculating', async () => {
    const result = await getDay(actor, '2026-12-10', now);
    expect(result).toMatchObject({ isClosed: true, closingDate: '2026-12-10' });
    expect(collection.getCollection).not.toHaveBeenCalled();
  });

  it('calculates an open day and writes nothing', async () => {
    orm.closingFirst.mockResolvedValue(null);
    const result = await getDay(actor, '2026-12-10', now);
    expect(result).toMatchObject({ isClosed: false });
    expect(orm.createClosing).not.toHaveBeenCalled();
  });
});
