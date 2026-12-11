import type { NextRequest, NextResponse } from 'next/server';

import { listAuditLogs } from '@/lib/audit-logs/audit-log.service';
import { AuditPermission } from '@/lib/audit-logs/constants';
import { parseAuditLogQuery } from '@/lib/audit-logs/schemas';
import { handleRoute, success } from '@/lib/common/http';

// AUD-01 — Search the audit trail (including per-transaction edit history). Read-only.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [AuditPermission.View], async ({ actor, requestId }) => {
    const { items, meta } = await listAuditLogs(parseAuditLogQuery(req.nextUrl.searchParams), actor.timeZone);
    return success(items, requestId, { meta });
  });
}
