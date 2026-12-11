import type { NextRequest, NextResponse } from 'next/server';

import { getItemDetail } from '@/lib/analytics/analytics.service';
import { AnalyticsPermission } from '@/lib/analytics/constants';
import { itemNotFound } from '@/lib/analytics/errors';
import { itemDetailQuerySchema, itemIdSchema, parseAnalyticsQuery } from '@/lib/analytics/schemas';
import { handleRoute, success } from '@/lib/common/http';

interface IRouteParams {
  readonly params: Promise<{ itemId: string }>;
}

// ANL-05 — Single product/service drill-in (inactive items stay analysable).
export function GET(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [AnalyticsPermission.View], async ({ actor, requestId }) => {
    const parsedId = itemIdSchema.safeParse((await params).itemId);
    if (!parsedId.success) {
      throw itemNotFound();
    }
    const query = parseAnalyticsQuery(itemDetailQuerySchema, req.nextUrl.searchParams);
    return success(await getItemDetail(actor, parsedId.data, query), requestId);
  });
}
