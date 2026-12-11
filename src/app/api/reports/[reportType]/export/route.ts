import { NextResponse, type NextRequest } from 'next/server';

import { handleRoute } from '@/lib/common/http';
import { ReportPermission } from '@/lib/reports/constants';
import { exportReport } from '@/lib/reports/export.service';
import { parseReportExportQuery, parseReportType } from '@/lib/reports/schemas';

interface IParams {
  params: Promise<{ reportType: string }>;
}

// RPT-02 — Download a report as csv | xlsx | pdf (synchronous; the file is the response body).
export function GET(req: NextRequest, { params }: IParams): Promise<NextResponse> {
  return handleRoute(req, [ReportPermission.Export], async ({ actor, audit, requestId }) => {
    const reportType = parseReportType((await params).reportType);
    const query = parseReportExportQuery(req.nextUrl.searchParams);
    const file = await exportReport(actor, audit, reportType, query);
    return new NextResponse(file.body as BodyInit, {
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
