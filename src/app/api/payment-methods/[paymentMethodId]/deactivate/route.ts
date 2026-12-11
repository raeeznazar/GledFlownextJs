import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { PaymentMethodPermission } from '@/lib/payment-methods/constants';
import { deactivatePaymentMethod } from '@/lib/payment-methods/payment-method.service';
import { parseId } from '@/lib/payment-methods/schemas';

interface IRouteParams {
  readonly params: Promise<{ paymentMethodId: string }>;
}

// PAY-04 — Deactivate a payment method (no request body).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [PaymentMethodPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).paymentMethodId, 'paymentMethodId');
    return success(await deactivatePaymentMethod(audit, id), requestId);
  });
}
