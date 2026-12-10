import {
  groupPermissionCatalog,
  type CatalogModuleResponse,
} from "@/lib/permissions/catalog-response";
import { db } from "@/prisma/db";

/** PRM-01: the full catalog, read from the database and grouped by module. */
export async function loadPermissionModules(): Promise<CatalogModuleResponse[]> {
  const rows = await db.orm.public.Permission.all();
  return groupPermissionCatalog(rows);
}
