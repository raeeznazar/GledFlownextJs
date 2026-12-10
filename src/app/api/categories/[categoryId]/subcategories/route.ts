import type { NextRequest, NextResponse } from 'next/server';

import { CategoryPermission } from '@/lib/categories/constants';
import { parseId, subcategoryCreateSchema } from '@/lib/categories/schemas';
import { createSubcategory } from '@/lib/categories/subcategory.service';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';

interface IRouteParams {
  readonly params: Promise<{ categoryId: string }>;
}

// SUB-01 — Create a subcategory (categoryId comes from the path only).
export function POST(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Manage], async ({ audit, requestId }) => {
    const categoryId = parseId((await params).categoryId, 'categoryId');
    const input = parseBody(subcategoryCreateSchema, await readJsonBody(req));
    return success(await createSubcategory(audit, categoryId, input), requestId, { status: 201 });
  });
}
