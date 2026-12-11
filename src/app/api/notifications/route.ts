import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { listMyNotifications } from '@/lib/notifications/notification.service';
import { parseNotificationListQuery } from '@/lib/notifications/schemas';

// NTF-01 — My notifications. Any authenticated user; rows are scoped to the JWT subject.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [], async ({ actor, requestId }) => {
    const query = parseNotificationListQuery(req.nextUrl.searchParams);
    const { items, meta } = await listMyNotifications(actor.userId, query);
    return success(items, requestId, { meta });
  });
}
