import type { NextRequest, NextResponse } from 'next/server';

import { createCategory, listCategoryTree } from '@/lib/categories/category.service';
import { CategoryPermission } from '@/lib/categories/constants';
import { withAllowedActions } from '@/lib/categories/mapper';
import { categoryCreateSchema, categoryListQuerySchema } from '@/lib/categories/schemas';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseQuery } from '@/lib/common/validation';
import { parseBody } from '@/lib/common/validation';

// CAT-01 — Management list (nested, includes inactive).
export function GET(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.View], async ({ actor, requestId }) => {
    const query = parseQuery(categoryListQuerySchema, req.nextUrl.searchParams);
    const tree = await listCategoryTree(query);
    return success(
      tree.map(category => withAllowedActions(category, actor.permissions)),
      requestId,
    );
  });
}

// CAT-02 — Create a category.
export function POST(req: NextRequest): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Create], async ({ audit, requestId }) => {
    const input = parseBody(categoryCreateSchema, await readJsonBody(req));
    return success(await createCategory(audit, input), requestId, { status: 201 });
  });
}
