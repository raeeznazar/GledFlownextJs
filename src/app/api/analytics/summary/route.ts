import type { NextRequest, NextResponse } from 'next/server';

import { getSummary } from '@/lib/analytics/analytics.service';
import { AnalyticsPermission } from '@/lib/analytics/constants';
import { summaryQuerySchema, parseAnalyticsQuery } from '@/lib/analytics/schemas';
import { handleRoute, success } from '@/lib/common/http';

// ANL-01 — Headline metrics, comparison and profitability waterfall.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [AnalyticsPermission.View], async ({ actor, requestId }) => {
    const query = parseAnalyticsQuery(summaryQuerySchema, req.nextUrl.searchParams);
    return success(await getSummary(actor, query), requestId);
  });
}
