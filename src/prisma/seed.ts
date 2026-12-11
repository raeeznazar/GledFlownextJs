/**
 * Idempotent seed for the Phase 1 permission catalog and the three system roles.
 * Run with: npm run seed
 *
 * - Permissions: inserted, or updated only when they differ from code; never deleted.
 * - Business settings: the singleton row is created with placeholder values only when absent.
 * - System roles: inserted or updated by name; their role_permissions are reconciled
 *   to the approved set (missing added, extras removed). Custom roles and user
 *   overrides are never touched.
 */
import { logger } from "@/lib/logger";
import {
  PERMISSION_DEFINITIONS,
  SYSTEM_ROLE_DEFINITIONS,
} from "@/lib/permissions/catalog-definitions";
import {
  findRoleByName,
  planMappingSync,
  planPermissionSync,
  resolvePermissionIds,
} from "@/lib/permissions/seed-plan";

import { db } from "./db";

interface ISeedSummary {
  permissionsCreated: number;
  permissionsUpdated: number;
  rolesChecked: number;
  mappingsAdded: number;
  mappingsRemoved: number;
  businessSettingsCreated: boolean;
}

/** BIZ-01..03 assume the singleton row exists; a fresh database gets a placeholder profile. */
const DEFAULT_BUSINESS_NAME = "My Business";
const DEFAULT_BUSINESS_TYPE = "general";

async function seed(): Promise<ISeedSummary> {
  // Statements on one transaction connection cannot run concurrently, so writes are sequential.
  return db.transaction(async (tx) => {
    const orm = tx.orm.public;
    const summary: ISeedSummary = {
      permissionsCreated: 0,
      permissionsUpdated: 0,
      rolesChecked: 0,
      mappingsAdded: 0,
      mappingsRemoved: 0,
      businessSettingsCreated: false,
    };

    if (!(await orm.BusinessSettings.first())) {
      await orm.BusinessSettings.create({
        name: DEFAULT_BUSINESS_NAME,
        businessType: DEFAULT_BUSINESS_TYPE,
      });
      summary.businessSettingsCreated = true;
    }

    const permissionPlan = planPermissionSync(await orm.Permission.all(), PERMISSION_DEFINITIONS);
    for (const { key, ...fields } of permissionPlan.toCreate) {
      await orm.Permission.create({ key, ...fields });
      summary.permissionsCreated += 1;
    }
    for (const { key, ...fields } of permissionPlan.toUpdate) {
      await orm.Permission.where({ key }).update(fields);
      summary.permissionsUpdated += 1;
    }

    const permissions = await orm.Permission.all();
    const idByKey = new Map(permissions.map((permission) => [permission.key, permission.id]));
    const roles = await orm.Role.all();
    const mappings = await orm.RolePermission.all();

    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const fields = {
        description: definition.description,
        experience: definition.experience,
        isSystem: true,
        status: "active" as const,
      };
      const existing = findRoleByName(roles, definition.name);
      const role = existing
        ? await orm.Role.where({ id: existing.id }).update(fields)
        : await orm.Role.create({ name: definition.name, ...fields });
      if (!role) throw new Error(`Seed error: could not upsert role ${definition.name}`);
      summary.rolesChecked += 1;

      const currentIds = mappings.filter((m) => m.roleId === role.id).map((m) => m.permissionId);
      const mappingPlan = planMappingSync(currentIds, resolvePermissionIds(definition, idByKey));
      for (const permissionId of mappingPlan.toAdd) {
        await orm.RolePermission.create({ roleId: role.id, permissionId });
        summary.mappingsAdded += 1;
      }
      for (const permissionId of mappingPlan.toRemove) {
        await orm.RolePermission.where({ roleId: role.id, permissionId }).delete();
        summary.mappingsRemoved += 1;
      }
    }

    return summary;
  });
}

seed().then(
  (summary) => {
    logger.info("Seed complete", { ...summary });
    process.exit(0);
  },
  (error: unknown) => {
    logger.error("Seed failed", error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
