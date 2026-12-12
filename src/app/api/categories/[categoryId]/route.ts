import type { NextRequest, NextResponse } from 'next/server';

import { deleteCategory, getCategoryDetail, updateCategory } from '@/lib/categories/category.service';
import { CategoryPermission } from '@/lib/categories/constants';
import { categoryUpdateSchema, parseId } from '@/lib/categories/schemas';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';

interface IRouteParams {
  readonly params: Promise<{ categoryId: string }>;
}

// CAT-03 — Detail with usage counts.
export function GET(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Manage], async ({ requestId }) => {
    const id = parseId((await params).categoryId, 'categoryId');
    return success(await getCategoryDetail(id), requestId);
  });
}

// CAT-04 — Rename / reorder.
export function PATCH(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).categoryId, 'categoryId');
    const input = parseBody(categoryUpdateSchema, await readJsonBody(req));
    return success(await updateCategory(audit, id, input), requestId);
  });
}

// CAT-07 — Delete, only when nothing references the category (otherwise 409: deactivate).
export function DELETE(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).categoryId, 'categoryId');
    return success(await deleteCategory(audit, id), requestId);
  });
}
