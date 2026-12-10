import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseQuery } from '@/lib/common/validation';
import { parseBody } from '@/lib/common/validation';
import { CustomerPermission } from '@/lib/customers/constants';
import { createCustomer, listCustomers } from '@/lib/customers/customer.service';
import { customerCreateSchema, customerListQuerySchema } from '@/lib/customers/schemas';

// CUS-01 — Customer list and Add Income customer search (stats computed in PostgreSQL).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [CustomerPermission.View], async ({ actor, requestId }) => {
    const { items, meta } = await listCustomers(
      actor,
      parseQuery(customerListQuerySchema, req.nextUrl.searchParams),
    );
    return success(items, requestId, { meta });
  });
}

// CUS-02 — Create / quick-add.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [CustomerPermission.Create], async ({ audit, requestId }) => {
    const input = parseBody(customerCreateSchema, await readJsonBody(req));
    return success(await createCustomer(audit, input), requestId, { status: 201 });
  });
}
