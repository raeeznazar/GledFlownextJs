import type { NextRequest, NextResponse } from 'next/server';

import { parseId } from '@/lib/categories/schemas';
import { handleRoute, success } from '@/lib/common/http';
import { unregisterDevice } from '@/lib/notifications/notification.service';

interface IRouteParams {
  readonly params: Promise<{ deviceId: string }>;
}

// NTF-05 — Unregister one of my devices (logout). Deactivates the row; idempotent.
export function DELETE(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [], async ({ audit, requestId }) => {
    const id = parseId((await params).deviceId, 'deviceId');
    return success(await unregisterDevice(audit, id), requestId);
  });
}
