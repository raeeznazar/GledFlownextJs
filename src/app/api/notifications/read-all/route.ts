import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { markAllRead } from '@/lib/notifications/notification.service';

// NTF-03 — Mark all of my unread notifications as read.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [], async ({ actor, requestId }) =>
    success(await markAllRead(actor.userId), requestId),
  );
}
