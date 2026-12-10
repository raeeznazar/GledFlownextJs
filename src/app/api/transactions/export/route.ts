import { NextResponse, type NextRequest } from 'next/server';

import { handleRoute } from '@/lib/common/http';
import { TransactionPermission } from '@/lib/transactions/constants';
import { prepareExport } from '@/lib/transactions/export.service';
import { parseExportQuery } from '@/lib/transactions/validation';

// TXN-07 — Export the filtered list as a streamed CSV/XLSX (synchronous, capped).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [TransactionPermission.Export], async ({ actor, audit, requestId }) => {
    const query = parseExportQuery(req.nextUrl.searchParams);
    const plan = await prepareExport(actor, audit, query, req.signal);
    return new NextResponse(plan.stream, {
      status: 200,
      headers: {
        'Content-Type': plan.contentType,
        'Content-Disposition': `attachment; filename="${plan.filename}"`,
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
        'X-Export-Row-Count': String(plan.rowCount),
      },
    });
  });
}
