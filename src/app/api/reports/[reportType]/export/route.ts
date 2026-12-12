import { NextResponse, type NextRequest } from 'next/server';

import { handleRoute } from '@/lib/common/http';
import { ReportPermission } from '@/lib/reports/constants';
import { assertExportAllowed } from '@/lib/reports/export-rate-limit';
import { exportReport } from '@/lib/reports/export.service';
import { parseReportExportQuery, parseReportType } from '@/lib/reports/schemas';

interface IParams {
  params: Promise<{ reportType: string }>;
}

// RPT-02 — Download a report as csv | xlsx | pdf (synchronous; the file is the response body).
export function GET(req: NextRequest, { params }: IParams): Promise<NextResponse> {
  return handleRoute(req, [ReportPermission.Export], async ({ actor, audit, requestId }) => {
    assertExportAllowed(actor.userId);
    const reportType = parseReportType((await params).reportType);
    const query = parseReportExportQuery(req.nextUrl.searchParams);
    const file = await exportReport(actor, audit, reportType, query);
    // The DOM typings only accept ArrayBuffer-backed views as BodyInit. Every renderer
    // (TextEncoder, ExcelJS, the PDF writer) returns a plain ArrayBuffer-backed array, never a
    // SharedArrayBuffer, so narrowing the type is sound.
    return new NextResponse(file.body as Uint8Array<ArrayBuffer>, {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Content-Length': String(file.body.byteLength),
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
      },
    });
  });
}
