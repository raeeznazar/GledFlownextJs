import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  RESOURCE_NOT_FOUND_CODE,
  ROLE_NOT_FOUND_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { getRole } from "@/lib/permissions/role-response";
import { withV1Handler } from "@/lib/permissions/v1-handler";
import { v1Fail, v1Ok } from "@/lib/permissions/v1-response";

const roleIdSchema = z.uuid();

// ROL-02 — Role details and default permissions.
interface IRoleRouteContext {
  params: Promise<{ roleId: string }>;
}

export function GET(req: NextRequest, { params }: IRoleRouteContext): Promise<NextResponse> {
  return withV1Handler(req, "ROL-02", async (requestId) => {
    const { roleId } = await params;
    if (!roleIdSchema.safeParse(roleId).success) {
      return v1Fail(VALIDATION_FAILED_MESSAGE, 422, VALIDATION_FAILED_CODE, requestId, {
        roleId: ["INVALID_FORMAT"],
      });
    }

    const role = await getRole(roleId);
    if (!role) return v1Fail(ROLE_NOT_FOUND_MESSAGE, 404, RESOURCE_NOT_FOUND_CODE, requestId);

    return v1Ok(role, requestId, "Role fetched successfully");
  });
}
