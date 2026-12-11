import type { NextRequest, NextResponse } from 'next/server';

import { BusinessPermission } from '@/lib/business/constants';
import { getBusiness, updateBusiness } from '@/lib/business/business.service';
import { businessUpdateSchema } from '@/lib/business/schemas';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';

// BIZ-01 — The business profile (singleton; no id is accepted from the client).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [BusinessPermission.Manage], async ({ requestId }) =>
    success(await getBusiness(), requestId),
  );
}

// BIZ-02 — Update name, type, currency and/or timezone.
export function PATCH(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [BusinessPermission.Manage], async ({ audit, requestId }) => {
    const input = parseBody(businessUpdateSchema, await readJsonBody(req));
    return success(await updateBusiness(audit, input), requestId);
  });
}
