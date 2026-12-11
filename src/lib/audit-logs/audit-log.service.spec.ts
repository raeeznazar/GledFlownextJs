import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ marker: 'db' }));
const repo = vi.hoisted(() => ({ listAuditPage: vi.fn() }));

vi.mock('@/prisma/db', () => ({ db }));
vi.mock('./repository', () => repo);

import { listAuditLogs } from './audit-log.service';
import type { TAuditLogQuery } from './schemas';

const query = { page: 2, limit: 10, sortOrder: 'desc' } as TAuditLogQuery;

const row = {
  id: 'a1',
  action: 'transaction.updated',
  entityType: 'transaction',
  entityId: 't1',
  entityLabel: 'TXN-1',
  changes: null,
  reason: null,
  metadata: null,
  requestId: null,
  ipAddress: null,
  userAgent: null,
  platform: null,
  createdAt: new Date('2026-12-10T10:30:00Z'),
  user: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  repo.listAuditPage.mockResolvedValue({ rows: [row], total: 25 });
});

describe('listAuditLogs', () => {
  it('passes the database host, query and time zone to the repository', async () => {
    await listAuditLogs(query, 'Asia/Kolkata');
    expect(repo.listAuditPage).toHaveBeenCalledWith(db, query, 'Asia/Kolkata');
  });

  it('maps rows to DTOs', async () => {
    const { items } = await listAuditLogs(query, 'UTC');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'a1', action: 'update', event: 'transaction.updated' });
  });

  it('builds page meta from the total', async () => {
    const { meta } = await listAuditLogs(query, 'UTC');
    expect(meta).toMatchObject({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNextPage: true,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
  });

  it('reports unset filters as null and keeps the applied ones', async () => {
    const { meta } = await listAuditLogs({ ...query, entityType: 'item' } as TAuditLogQuery, 'UTC');
    expect(meta.appliedFilters).toEqual({
      entityType: 'item',
      entityId: null,
      actorId: null,
      action: null,
      startDate: null,
      endDate: null,
    });
  });
});
