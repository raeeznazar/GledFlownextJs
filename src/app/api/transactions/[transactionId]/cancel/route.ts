import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { ExpensePermission, TransactionPermission } from '@/lib/transactions/constants';
import { cancelSchema } from '@/lib/transactions/schemas';
import { cancelTransaction } from '@/lib/transactions/transaction.service';
import { parseTransactionId } from '@/lib/transactions/validation';

interface IRouteParams {
  readonly params: Promise<{ transactionId: string }>;
}

// TXN-05 — Cancel with a mandatory reason (never deletes).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(
    req,
    [
      TransactionPermission.CancelOwn,
      TransactionPermission.CancelAll,
      ExpensePermission.CancelOwn,
      ExpensePermission.CancelAll,
    ],
    async ({ actor, audit, requestId }) => {
      const id = parseTransactionId((await params).transactionId);
      const input = parseBody(cancelSchema, await readJsonBody(req));
      return success(await cancelTransaction(actor, audit, id, input), requestId);
    },
  );
}
