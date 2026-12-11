import type { NextRequest, NextResponse } from 'next/server';

import { getItemRankings } from '@/lib/analytics/analytics.service';
import { AnalyticsPermission } from '@/lib/analytics/constants';
import { itemsQuerySchema, parseAnalyticsQuery } from '@/lib/analytics/schemas';
import { handleRoute, success } from '@/lib/common/http';

// ANL-04 — Product/service rankings and per-item profitability (page/limit pagination).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [AnalyticsPermission.View], async ({ actor, requestId }) => {
    const query = parseAnalyticsQuery(itemsQuerySchema, req.nextUrl.searchParams);
    const { items, meta } = await getItemRankings(actor, query);
    return success(items, requestId, { meta });
  });
}
