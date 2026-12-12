import type { NextRequest, NextResponse } from 'next/server';

import { CategoryPermission } from '@/lib/categories/constants';
import { parseId } from '@/lib/categories/schemas';
import { deactivateSubcategory } from '@/lib/categories/subcategory.service';
import { handleRoute, success } from '@/lib/common/http';

interface IRouteParams {
  readonly params: Promise<{ subcategoryId: string }>;
}

// SUB-03 — Deactivate a subcategory (no request body is defined by the spec).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Deactivate], async ({ audit, requestId }) => {
    const id = parseId((await params).subcategoryId, 'subcategoryId');
    return success(await deactivateSubcategory(audit, id), requestId);
  });
}
