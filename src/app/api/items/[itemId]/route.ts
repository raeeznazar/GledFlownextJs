import type { NextRequest, NextResponse } from 'next/server';

import { parseId } from '@/lib/categories/schemas';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { ItemPermission } from '@/lib/items/constants';
import { getItem, updateItem } from '@/lib/items/item.service';
import { itemUpdateSchema } from '@/lib/items/schemas';

interface IRouteParams {
  readonly params: Promise<{ itemId: string }>;
}

// ITM-03 — Item detail (inactive items stay readable).
export function GET(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.View], async ({ requestId }) => {
    const id = parseId((await params).itemId, 'itemId');
    return success(await getItem(id), requestId);
  });
}

// ITM-04 — Edit an active item.
export function PATCH(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).itemId, 'itemId');
    const input = parseBody(itemUpdateSchema, await readJsonBody(req));
    return success(await updateItem(audit, id, input), requestId);
  });
}
