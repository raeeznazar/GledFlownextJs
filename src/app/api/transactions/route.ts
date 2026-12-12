import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { ExpensePermission, TransactionPermission } from '@/lib/transactions/constants';
import { parseIdempotencyKey } from '@/lib/transactions/idempotency.service';
import { createTransaction, listTransactions } from '@/lib/transactions/transaction.service';
import { parseCreateBody, parseListQuery } from '@/lib/transactions/validation';

const ENDPOINT = 'POST /api/transactions';

// TXN-01 — List transactions (record scope enforced server-side).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(
    req,
    [
      TransactionPermission.ViewOwn,
      TransactionPermission.ViewAll,
      ExpensePermission.ViewOwn,
      ExpensePermission.ViewAll,
    ],
    async ({ actor, requestId }) => {
      const query = parseListQuery(req.nextUrl.searchParams);
      const { items, meta } = await listTransactions(actor, query);
      return success(items, requestId, { meta });
    },
  );
}

// TXN-02 — Create an income or expense (idempotent).
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(
    req,
    [TransactionPermission.Create, ExpensePermission.Create],
    async ({ actor, audit, requestId }) => {
      const key = parseIdempotencyKey(req.headers.get('idempotency-key'));
      const input = parseCreateBody(await readJsonBody(req));
      const result = await createTransaction(actor, audit, { key, endpoint: ENDPOINT }, input);
      const headers: Record<string, string> = { Location: `/api/transactions/${result.data.id}` };
      if (result.replayed) {
        headers['Idempotent-Replayed'] = 'true';
      }
      return success(result.data, requestId, { status: result.status, headers });
    },
  );
}
