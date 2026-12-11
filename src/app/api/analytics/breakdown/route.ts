import type { NextRequest, NextResponse } from 'next/server';

import { getBreakdown } from '@/lib/analytics/analytics.service';
import { AnalyticsPermission } from '@/lib/analytics/constants';
import { breakdownQuerySchema, parseAnalyticsQuery } from '@/lib/analytics/schemas';
import { handleRoute, success } from '@/lib/common/http';

// ANL-03 — Grouped totals by category, subcategory, payment method, weekday, month or hour.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [AnalyticsPermission.View], async ({ actor, requestId }) => {
    const query = parseAnalyticsQuery(breakdownQuerySchema, req.nextUrl.searchParams);
    return success(await getBreakdown(actor, query), requestId);
  });
}
