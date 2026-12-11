import type { NextRequest, NextResponse } from 'next/server';

import { getInsights } from '@/lib/analytics/analytics.service';
import { AnalyticsPermission } from '@/lib/analytics/constants';
import { insightsQuerySchema, parseAnalyticsQuery } from '@/lib/analytics/schemas';
import { handleRoute, success } from '@/lib/common/http';

// ANL-06 — Deterministic, rule-based business insights and opportunities (cached 10 min).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [AnalyticsPermission.View], async ({ actor, requestId }) => {
    const query = parseAnalyticsQuery(insightsQuerySchema, req.nextUrl.searchParams);
    return success(await getInsights(actor, query), requestId);
  });
}
