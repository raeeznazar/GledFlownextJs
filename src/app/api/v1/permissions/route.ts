import type { NextRequest, NextResponse } from "next/server";

import { loadPermissionModules } from "@/lib/permissions/catalog-service";
import { withV1Handler } from "@/lib/permissions/v1-handler";
import { v1Ok } from "@/lib/permissions/v1-response";

// PRM-01 — Permission catalog grouped by module.
export function GET(req: NextRequest): Promise<NextResponse> {
  return withV1Handler(req, "PRM-01", async (requestId) =>
    v1Ok({ modules: await loadPermissionModules() }, requestId, "Permissions fetched successfully")
  );
}
