import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { ReportPermission } from '@/lib/reports/constants';
import { generateReport } from '@/lib/reports/report.service';
import { parseReportQuery, parseReportType } from '@/lib/reports/schemas';

interface IParams {
  params: Promise<{ reportType: string }>;
}

// RPT-01 — Generate a report preview (revenue | expense | profitability).
export function GET(req: NextRequest, { params }: IParams): Promise<NextResponse> {
  return handleRoute(req, [ReportPermission.View], async ({ actor, requestId }) => {
    const reportType = parseReportType((await params).reportType);
    const query = parseReportQuery(req.nextUrl.searchParams);
    return success(await generateReport(actor, reportType, query), requestId);
  });
}
