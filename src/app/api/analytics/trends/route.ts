import type { NextRequest, NextResponse } from 'next/server';

import { getTrends } from '@/lib/analytics/analytics.service';
import { AnalyticsPermission } from '@/lib/analytics/constants';
import { trendsQuerySchema, parseAnalyticsQuery } from '@/lib/analytics/schemas';
import { handleRoute, success } from '@/lib/common/http';

// ANL-02 — Zero-filled time series for revenue, refunds, expenses and profit.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [AnalyticsPermission.View], async ({ actor, requestId }) => {
    const query = parseAnalyticsQuery(trendsQuerySchema, req.nextUrl.searchParams);
    return success(await getTrends(actor, query), requestId);
  });
}
