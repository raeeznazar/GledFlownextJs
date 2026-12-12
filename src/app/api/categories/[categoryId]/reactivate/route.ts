import type { NextRequest, NextResponse } from 'next/server';

import { reactivateCategory } from '@/lib/categories/category.service';
import { CategoryPermission } from '@/lib/categories/constants';
import { parseId } from '@/lib/categories/schemas';
import { handleRoute, success } from '@/lib/common/http';

interface IRouteParams {
  readonly params: Promise<{ categoryId: string }>;
}

// CAT-06 — Reactivate a category (no request body is defined by the spec).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Deactivate], async ({ audit, requestId }) => {
    const id = parseId((await params).categoryId, 'categoryId');
    return success(await reactivateCategory(audit, id), requestId);
  });
}
