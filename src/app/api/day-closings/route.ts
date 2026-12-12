import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody, parseQuery } from '@/lib/common/validation';
import { DayClosingPermission } from '@/lib/day-closings/constants';
import { closeDay, listClosings } from '@/lib/day-closings/day-closing.service';
import { dayClosingCreateSchema, dayClosingListQuerySchema } from '@/lib/day-closings/schemas';

// DAY-01 — Past closings (stored snapshots, newest closing date first by default).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [DayClosingPermission.View], async ({ requestId }) => {
    const query = parseQuery(dayClosingListQuerySchema, req.nextUrl.searchParams);
    const { items, meta } = await listClosings(query);
    return success(items, requestId, { meta });
  });
}

// DAY-03 — Close a business day with the counted cash.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [DayClosingPermission.Manage], async ({ actor, audit, requestId }) => {
    const input = parseBody(dayClosingCreateSchema, await readJsonBody(req));
    return success(await closeDay(actor, audit, input), requestId, { status: 201 });
  });
}
