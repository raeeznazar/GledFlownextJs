import type { NextRequest, NextResponse } from 'next/server';

import { parseId } from '@/lib/categories/schemas';
import { handleRoute, success } from '@/lib/common/http';
import { ItemPermission } from '@/lib/items/constants';
import { deactivateItem } from '@/lib/items/item.service';

interface IRouteParams {
  readonly params: Promise<{ itemId: string }>;
}

// ITM-05 — Deactivate an item (no request body; items are never deleted).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [ItemPermission.Deactivate], async ({ audit, requestId }) => {
    const id = parseId((await params).itemId, 'itemId');
    return success(await deactivateItem(audit, id), requestId);
  });
}
