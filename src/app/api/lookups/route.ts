import { NextResponse, type NextRequest } from 'next/server';

import { ifNoneMatchHit } from '@/lib/categories/etag';
import { handleRoute, success } from '@/lib/common/http';
import { parseQuery } from '@/lib/common/validation';
import { LOOKUP_CACHE_CONTROL, LOOKUP_VERSION_HEADER } from '@/lib/lookups/constants';
import { getLookups } from '@/lib/lookups/lookup.service';
import { lookupQuerySchema } from '@/lib/lookups/schemas';

// LKP-01 — bootstrap lookups for any authenticated user (spec 12). Sections that depend on
// the caller's permissions are part of the hashed content, so the ETag is per audience.
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [], async ({ requestId, actor }) => {
    parseQuery(lookupQuerySchema, req.nextUrl.searchParams);
    const lookups = await getLookups(actor.permissions);
    const etag = `"${lookups.version}"`;
    const headers = {
      ETag: etag,
      [LOOKUP_VERSION_HEADER]: lookups.version,
      'Cache-Control': LOOKUP_CACHE_CONTROL,
      Vary: 'Authorization',
    };
    if (ifNoneMatchHit(req.headers.get('if-none-match'), etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: { ...headers, 'X-Request-Id': requestId },
      });
    }
    return success(lookups, requestId, { headers });
  });
}
