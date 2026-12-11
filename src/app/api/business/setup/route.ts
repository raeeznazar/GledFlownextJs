import type { NextRequest, NextResponse } from 'next/server';

import { BusinessPermission } from '@/lib/business/constants';
import { setupBusiness } from '@/lib/business/business.service';
import { businessSetupSchema } from '@/lib/business/schemas';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';

// BIZ-03 — One-time setup (409 BUSINESS_ALREADY_SETUP once setup_completed is true).
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [BusinessPermission.Manage], async ({ audit, requestId }) => {
    const input = parseBody(businessSetupSchema, await readJsonBody(req));
    return success(await setupBusiness(audit, input), requestId);
  });
}
