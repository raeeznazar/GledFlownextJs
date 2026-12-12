import type { NextRequest, NextResponse } from 'next/server';

import { CategoryPermission } from '@/lib/categories/constants';
import { parseId, subcategoryUpdateSchema } from '@/lib/categories/schemas';
import { deleteSubcategory, updateSubcategory } from '@/lib/categories/subcategory.service';
import { handleRoute, readJsonBody, success } from '@/lib/common/http';
import { parseBody } from '@/lib/common/validation';

interface IRouteParams {
  readonly params: Promise<{ subcategoryId: string }>;
}

// SUB-02 — Rename / reorder (moving to another category is not supported).
export function PATCH(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).subcategoryId, 'subcategoryId');
    const input = parseBody(subcategoryUpdateSchema, await readJsonBody(req));
    return success(await updateSubcategory(audit, id, input), requestId);
  });
}

// SUB-05 — Delete, only when nothing references the subcategory (otherwise 409: deactivate).
export function DELETE(req: NextRequest, { params }: IRouteParams): Promise<NextResponse> {
  return handleRoute(req, [CategoryPermission.Manage], async ({ audit, requestId }) => {
    const id = parseId((await params).subcategoryId, 'subcategoryId');
    return success(await deleteSubcategory(audit, id), requestId);
  });
}
