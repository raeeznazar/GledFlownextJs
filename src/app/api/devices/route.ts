import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { registerDevice } from '@/lib/notifications/notification.service';
import { deviceRegisterSchema } from '@/lib/notifications/schemas';

// NTF-04 — Register (or refresh) an Expo push token for the caller.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [], async ({ audit, requestId }) => {
    const input = parseBody(deviceRegisterSchema, await readJsonBody(req));
    return success(await registerDevice(audit, input), requestId, {
      status: 201,
    });
  });
}
