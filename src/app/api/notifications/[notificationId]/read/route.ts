import type { NextRequest, NextResponse } from 'next/server';

import { parseId } from '@/lib/categories/schemas';
import { handleRoute, success } from '@/lib/common/http';
import { markRead } from '@/lib/notifications/notification.service';

interface IRouteParams {
  readonly params: Promise<{ notificationId: string }>;
}

// NTF-02 — Mark one of my notifications as read (idempotent; no request body).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [], async ({ actor, requestId }) => {
    const id = parseId((await params).notificationId, 'notificationId');
    return success(await markRead(actor.userId, id), requestId);
  });
}
