import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, success } from '@/lib/common/http';
import { CustomerPermission } from '@/lib/customers/constants';
import { deactivateCustomer } from '@/lib/customers/customer.service';
import { parseCustomerId } from '@/lib/customers/schemas';

interface IRouteParams {
  readonly params: Promise<{ customerId: string }>;
}

// CUS-05 — deactivate a customer (no body; customers are never deleted).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CustomerPermission.Deactivate], async ({ actor, audit, requestId }) => {
    const id = parseCustomerId((await params).customerId);
    return success(await deactivateCustomer(actor, audit, id), requestId);
  });
}
