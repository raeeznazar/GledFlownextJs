import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { parseQuery } from '@/lib/common/validation';
import { searchQuerySchema } from '@/lib/search/schemas';
import { globalSearch } from '@/lib/search/search.service';

// SRC-01 — Global search. Any authenticated user may call it; each result group is gated by
// that module's own permission inside the service (a missing group is omitted, never a 403).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [], async ({ requestId, actor }) => {
    const { q, limit } = parseQuery(searchQuerySchema, req.nextUrl.searchParams);
    const results = await globalSearch(actor, q, limit);
    return success(results, requestId, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
