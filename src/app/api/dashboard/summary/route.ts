import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { DashboardPermission } from '@/lib/dashboard/constants';
import { getDashboardSummary } from '@/lib/dashboard/dashboard.service';
import { parseSummaryQuery } from '@/lib/dashboard/schemas';

// DSH-01 — KPI cards. Permission-shaped: activity for dashboard:view callers, financials only
// for callers with analytics:view AND transaction:view_all (omitted, never zeroed, otherwise).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [DashboardPermission.View], async ({ actor, requestId }) => {
    const query = parseSummaryQuery(req.nextUrl.searchParams);
    return success(await getDashboardSummary(actor, query), requestId);
  });
}
