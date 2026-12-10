import type { NextRequest, NextResponse } from 'next/server';

import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { ItemPermission } from '@/lib/items/constants';
import { createItem, listItems } from '@/lib/items/item.service';
import { itemCreateSchema, parseItemListQuery } from '@/lib/items/schemas';

// ITM-01 — Catalog list and Add Transaction item picker (active items by default).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.View], async ({ requestId }) => {
    const { items, meta } = await listItems(parseItemListQuery(req.nextUrl.searchParams));
    return success(items, requestId, { meta });
  });
}

// ITM-02 — Create a product or service.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.Manage], async ({ audit, requestId }) => {
    const input = parseBody(itemCreateSchema, await readJsonBody(req));
    return success(await createItem(audit, input), requestId, { status: 201 });
  });
}
