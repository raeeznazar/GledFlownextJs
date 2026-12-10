import type { NextRequest, NextResponse } from "next/server";

import { listRoles } from "@/lib/permissions/role-response";
import { withApiHandler } from "@/lib/permissions/api-handler";
import { apiOk } from "@/lib/permissions/api-response";

// ROL-01 — List roles (active system roles in Phase 1).
export function GET(req: NextRequest): Promise<NextResponse> {
  return withApiHandler(req, "ROL-01", async (requestId) =>
    apiOk(await listRoles(), requestId, "Roles fetched successfully")
  );
}
