import { NextResponse, type NextRequest } from 'next/server';

import { ifNoneMatchHit } from '@/lib/categories/etag';
import { getCachedLookups } from '@/lib/categories/lookup-cache';
import { lookupQuerySchema } from '@/lib/categories/schemas';
import { handleRoute, success } from '@/lib/common/http';
import { parseQuery } from '@/lib/common/validation';

// LKP-01 — Lookups for any authenticated user. This build serves the active category tree
// only (spec 12); the other sections belong to their own modules.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [], async ({ requestId }) => {
    parseQuery(lookupQuerySchema, req.nextUrl.searchParams);
    const { version, categories } = await getCachedLookups();
    const etag = `"${version}"`;
    const headers = {
      ETag: etag,
      'X-Lookups-Version': version,
      'Cache-Control': 'private, no-cache',
    };
    if (ifNoneMatchHit(req.headers.get('if-none-match'), etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: { ...headers, 'X-Request-Id': requestId },
      });
    }
    return success({ version, categories }, requestId, { headers });
  });
}
