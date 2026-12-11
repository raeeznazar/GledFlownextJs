import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { DayClosingPermission } from '@/lib/day-closings/constants';
import { getDay } from '@/lib/day-closings/day-closing.service';

interface IRouteParams {
  readonly params: Promise<{ date: string }>;
}

// DAY-02 — Preview an open day (nothing is written) or return the stored closing snapshot.
export function GET(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [DayClosingPermission.View], async ({ actor, requestId }) =>
    success(await getDay(actor, (await params).date), requestId),
  );
}
