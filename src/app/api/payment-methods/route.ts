import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody, parseQuery } from '@/lib/common/validation';
import { PaymentMethodPermission } from '@/lib/payment-methods/constants';
import {
  createPaymentMethod,
  listPaymentMethods,
} from '@/lib/payment-methods/payment-method.service';
import {
  paymentMethodCreateSchema,
  paymentMethodListQuerySchema,
} from '@/lib/payment-methods/schemas';

// PAY-01 — Management list (active and inactive, with usage counts).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [PaymentMethodPermission.Manage], async ({ requestId }) => {
    const query = parseQuery(paymentMethodListQuerySchema, req.nextUrl.searchParams);
    const { items, meta } = await listPaymentMethods(query);
    return success(items, requestId, { meta });
  });
}

// PAY-02 — Create a payment method.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [PaymentMethodPermission.Manage], async ({ audit, requestId }) => {
    const input = parseBody(paymentMethodCreateSchema, await readJsonBody(req));
    return success(await createPaymentMethod(audit, input), requestId, { status: 201 });
  });
}
