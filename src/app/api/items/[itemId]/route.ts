import type { NextRequest, NextResponse } from 'next/server';

import { parseId } from '@/lib/categories/schemas';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';
import { ItemPermission } from '@/lib/items/constants';
import { deleteItem, getItem, updateItem } from '@/lib/items/item.service';
import { withItemActions } from '@/lib/items/mapper';
import { itemUpdateSchema } from '@/lib/items/schemas';

interface IRouteParams {
  readonly params: Promise<{ itemId: string }>;
}

// ITM-03 — Item detail (inactive items stay readable).
export function GET(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.View], async ({ actor, requestId }) => {
    const id = parseId((await params).itemId, 'itemId');
    return success(withItemActions(await getItem(id), actor.permissions), requestId);
  });
}

// ITM-04 — Edit an active item.
export function PATCH(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.Edit], async ({ audit, requestId }) => {
    const id = parseId((await params).itemId, 'itemId');
    const input = parseBody(itemUpdateSchema, await readJsonBody(req));
    return success(await updateItem(audit, id, input), requestId);
  });
}

// ITM-07 — Delete, only when no transaction references the item (otherwise 409: deactivate).
export function DELETE(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.Delete], async ({ audit, requestId }) => {
    const id = parseId((await params).itemId, 'itemId');
    return success(await deleteItem(audit, id), requestId);
  });
}
