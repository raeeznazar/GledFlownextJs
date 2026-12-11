import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { PaymentMethodPermission } from '@/lib/payment-methods/constants';
import { updatePaymentMethod } from '@/lib/payment-methods/payment-method.service';
import { parseId, paymentMethodUpdateSchema } from '@/lib/payment-methods/schemas';

interface IRouteParams {
  readonly params: Promise<{ paymentMethodId: string }>;
}

// PAY-03 — Rename / re-describe / reorder.
export function PATCH(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [PaymentMethodPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).paymentMethodId, 'paymentMethodId');
    const input = parseBody(paymentMethodUpdateSchema, await readJsonBody(req));
    return success(await updatePaymentMethod(audit, id, input), requestId);
  });
}
