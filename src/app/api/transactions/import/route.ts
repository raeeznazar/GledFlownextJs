import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { ExpensePermission, TransactionPermission } from '@/lib/transactions/constants';
import { parseIdempotencyKey } from '@/lib/transactions/idempotency.service';
import { assertImportAllowed } from '@/lib/transactions/import-rate-limit';
import { importTransactions } from '@/lib/transactions/import.service';
import { readUploadedFile } from '@/lib/transactions/import-upload';

const DRY_RUN_PARAM = 'dryRun';

// TXN-09 — Bulk-import income and expense rows from an .xlsx file (all or nothing).
// `?dryRun=true` validates the whole file and reports every problem without saving anything.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(
    req,
    [TransactionPermission.Create, ExpensePermission.Create],
    async ({ actor, audit, requestId }) => {
      assertImportAllowed(actor.userId);
      const dryRun = req.nextUrl.searchParams.get(DRY_RUN_PARAM) === 'true';
      const idempotencyKey = dryRun
        ? null
        : parseIdempotencyKey(req.headers.get('idempotency-key'));
      const file = await readUploadedFile(req);
      const result = await importTransactions(actor, audit, {
        fileName: file.name,
        bytes: file.bytes,
        dryRun,
        idempotencyKey,
      });
      const headers: Record<string, string> = result.replayed
        ? { 'Idempotent-Replayed': 'true' }
        : {};
      return success(result.data, requestId, { status: result.status, headers });
    },
  );
}
