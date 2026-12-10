import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  audit: vi.fn(),
  countMatching: vi.fn(),
  fetchRowsAfter: vi.fn(),
}));

vi.mock('@/prisma/db', () => ({
  db: { transaction: (fn: (tx: unknown) => unknown) => fn({}) },
}));
vi.mock('./audit', () => ({ recordTransactionAudit: h.audit }));
vi.mock('./repository', () => ({
  countMatching: h.countMatching,
  fetchRows: vi.fn(),
  fetchRowsAfter: h.fetchRowsAfter,
  supportsKeyset: () => true,
  cursorOf: (row: { id: string }) => ({ value: row.id, id: row.id }),
}));

import type { IActor } from '../common/http';

import { prepareExport } from './export.service';
import type { TExportQuery } from './schemas';

const audit = { actorId: 'u', requestId: 'r', ip: null, platform: null, userAgent: null };
const actor = (permissions: string[]): IActor => ({ userId: 'u', permissions, timeZone: 'UTC' });
const query = { format: 'csv' } as TExportQuery;

const makeRow = (n: number): Record<string, unknown> => ({
  id: `id-${n}`,
  referenceNo: `INC-${n}`,
  type: 'income',
  status: 'completed',
  occurredAt: new Date('2026-01-01T00:00:00Z'),
  quantity: '1',
  unitPrice: '1.00',
  discountAmount: '0.00',
  total: '1.00',
  category: null,
  subcategory: null,
  item: null,
  customer: { name: 'A', phone: '+91 98765 43210' },
  payeeName: null,
  paymentMethod: null,
  recordedBy: null,
  refundReason: null,
  remarks: null,
});

const actions = (): string[] => h.audit.mock.calls.map(call => call[2].action as string);

beforeEach(() => {
  vi.clearAllMocks();
  process.env['TRANSACTION_EXPORT_PAGE_SIZE'] = '2';
});

describe('prepareExport', () => {
  it('returns the same 403 as the list when the caller has no read scope', async () => {
    await expect(prepareExport(actor(['transaction:export']), audit, query)).rejects.toMatchObject({
      status: 403,
      code: 'PERMISSION_DENIED',
    });
    expect(h.countMatching).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it('streams every page by keyset, keeps phones intact and audits the real row count', async () => {
    h.countMatching.mockResolvedValue(3);
    h.fetchRowsAfter
      .mockResolvedValueOnce([makeRow(1), makeRow(2)])
      .mockResolvedValueOnce([makeRow(3)]);
    const plan = await prepareExport(actor(['transaction:view_all']), audit, query);
    const text = await new Response(plan.stream).text();
    expect(text.trim().split('\r\n')).toHaveLength(4);
    expect(text).toContain('+91 98765 43210');
    expect(h.fetchRowsAfter).toHaveBeenCalledTimes(2);
    expect(h.fetchRowsAfter.mock.calls[1]?.[3]).toEqual({ value: 'id-2', id: 'id-2' });
    expect(actions()).toEqual(['transaction.exported', 'transaction.export_finished']);
    expect(h.audit.mock.calls[1]?.[2].metadata).toMatchObject({ status: 'completed', rowCount: 3 });
  });

  it('stops paging and records an aborted export when the client cancels', async () => {
    h.countMatching.mockResolvedValue(10);
    h.fetchRowsAfter.mockResolvedValue([makeRow(1), makeRow(2)]);
    const plan = await prepareExport(actor(['transaction:view_all']), audit, query);
    const reader = plan.stream.getReader();
    await reader.read(); // header
    await reader.read(); // first data row
    await reader.cancel();
    expect(h.fetchRowsAfter).toHaveBeenCalledTimes(1);
    expect(actions()).toEqual(['transaction.exported', 'transaction.export_finished']);
    expect(h.audit.mock.calls[1]?.[2].metadata).toMatchObject({ status: 'aborted', rowCount: 1 });
  });

  it('rejects an export above the ceiling before auditing', async () => {
    process.env['TRANSACTION_EXPORT_MAX_ROWS'] = '1';
    h.countMatching.mockResolvedValue(2);
    try {
      await expect(
        prepareExport(actor(['transaction:view_all']), audit, query),
      ).rejects.toMatchObject({ code: 'EXPORT_TOO_LARGE' });
      expect(h.audit).not.toHaveBeenCalled();
    } finally {
      delete process.env['TRANSACTION_EXPORT_MAX_ROWS'];
    }
  });
});
