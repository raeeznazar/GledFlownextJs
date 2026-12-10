import type { NextRequest, NextResponse } from "next/server";

import { listRoles } from "@/lib/permissions/role-response";
import { withV1Handler } from "@/lib/permissions/v1-handler";
import { v1Ok } from "@/lib/permissions/v1-response";

// ROL-01 — List roles (active system roles in Phase 1).
export function GET(req: NextRequest): Promise<NextResponse> {
  return withV1Handler(req, "ROL-01", async (requestId) =>
    v1Ok(await listRoles(), requestId, "Roles fetched successfully")
  );
}
