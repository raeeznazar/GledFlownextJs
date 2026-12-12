import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { TransactionPermission } from '@/lib/transactions/constants';
import { parseIdempotencyKey } from '@/lib/transactions/idempotency.service';
import { refundCreateSchema } from '@/lib/transactions/schemas';
import { createRefund } from '@/lib/transactions/transaction.service';
import { parseTransactionId } from '@/lib/transactions/validation';

interface IRouteParams {
  readonly params: Promise<{ transactionId: string }>;
}

// TXN-06 — Create a refund against an income (idempotent, row-locked). Needs its own permission.
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [TransactionPermission.Refund], async ({ actor, audit, requestId }) => {
    const key = parseIdempotencyKey(req.headers.get('idempotency-key'));
    const originalId = parseTransactionId((await params).transactionId);
    const input = parseBody(refundCreateSchema, await readJsonBody(req));
    const result = await createRefund(
      actor,
      audit,
      { key, endpoint: `POST /api/transactions/${originalId}/refunds` },
      originalId,
      input,
    );
    const headers: Record<string, string> = {
      Location: `/api/transactions/${result.data.refund.id}`,
    };
    if (result.replayed) {
      headers['Idempotent-Replayed'] = 'true';
    }
    return success(result.data, requestId, { status: result.status, headers });
  });
}
