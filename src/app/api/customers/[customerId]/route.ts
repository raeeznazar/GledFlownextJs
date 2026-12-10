import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { CustomerPermission } from '@/lib/customers/constants';
import { getCustomer, updateCustomer } from '@/lib/customers/customer.service';
import { customerUpdateSchema, parseCustomerId } from '@/lib/customers/schemas';

interface IRouteParams {
  readonly params: Promise<{ customerId: string }>;
}

// CUS-03 — Customer Details header summary. History: GET /transactions?customerId=... (TXN-01).
export function GET(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CustomerPermission.View], async ({ actor, requestId }) => {
    const id = parseCustomerId((await params).customerId);
    return success(await getCustomer(actor, id), requestId);
  });
}

// CUS-04 — Edit (status is never editable here).
export function PATCH(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CustomerPermission.Edit], async ({ actor, audit, requestId }) => {
    const id = parseCustomerId((await params).customerId);
    const input = parseBody(customerUpdateSchema, await readJsonBody(req));
    return success(await updateCustomer(actor, audit, id, input), requestId);
  });
}
