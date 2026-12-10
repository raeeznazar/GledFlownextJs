import type { NextRequest, NextResponse } from "next/server";

import { loadPermissionModules } from "@/lib/permissions/catalog-service";
import { withApiHandler } from "@/lib/permissions/api-handler";
import { apiOk } from "@/lib/permissions/api-response";

// PRM-01 — Permission catalog grouped by module.
export function GET(req: NextRequest): Promise<NextResponse> {
  return withApiHandler(req, "PRM-01", async (requestId) =>
    apiOk({ modules: await loadPermissionModules() }, requestId, "Permissions fetched successfully")
  );
}
