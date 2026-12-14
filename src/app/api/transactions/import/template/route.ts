import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { handleRoute } from '@/lib/common/http';
import { parseQuery } from '@/lib/common/validation';
import { ExpensePermission, TransactionPermission } from '@/lib/transactions/constants';
import {
  IMPORT_TEMPLATES,
  ImportTemplateKind,
  XLSX_MIME_TYPE,
} from '@/lib/transactions/import-columns';
import { buildImportTemplate } from '@/lib/transactions/import-template';
import { assertCan } from '@/lib/transactions/scope.service';

const querySchema = z.object({ type: z.enum(Object.values(ImportTemplateKind)) });

// TXN-10 — Download the expense or income import template (`?type=expense|income`).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(
    req,
    [TransactionPermission.Create, ExpensePermission.Create],
    async ({ actor, requestId }) => {
      const { type } = parseQuery(querySchema, req.nextUrl.searchParams);
      // Each template needs the create permission of its own type.
      assertCan(actor.permissions, type, 'Create');
      const bytes = await buildImportTemplate(type);
      // Uint8Array is a valid body at runtime; the DOM typings only accept ArrayBuffer views
      // backed by a plain ArrayBuffer, which writeBuffer's result is not declared as.
      return new NextResponse(bytes as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': XLSX_MIME_TYPE,
          'Content-Disposition': `attachment; filename="${IMPORT_TEMPLATES[type].fileName}"`,
          'Cache-Control': 'no-store',
          'X-Request-Id': requestId,
        },
      });
    },
  );
}
