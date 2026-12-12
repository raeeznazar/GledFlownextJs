/**
 * Idempotent seed for the Phase 1 permission catalog and the three system roles.
 * Run with: npm run seed
 *
 * - Permissions: inserted, or updated only when they differ from code. A key listed in
 *   RETIRED_PERMISSIONS is first copied to its replacements (roles and user overrides), then deleted.
 *   NARROWED_PERMISSIONS (kept keys that lost scope) are copied the same way, once, in the run
 *   that first creates transaction:refund.
 * - Business settings: the singleton row is created with placeholder values only when absent.
 * - Payment methods: Cash, Online and Cheque are added when missing (matched by code or name);
 *   existing rows are never changed, so renames and deactivations survive a re-seed.
 * - System roles: inserted or updated by name; their role_permissions are reconciled
 *   to the approved set (missing added, extras removed). Custom roles and user
 *   overrides are never touched.
 */
import { logger } from "@/lib/logger";
import { DEFAULT_PAYMENT_METHODS } from "@/lib/payment-methods/constants";
import {
  NARROWED_PERMISSIONS,
  NARROWED_PERMISSIONS_TRIGGER,
  PERMISSION_DEFINITIONS,
  RETIRED_PERMISSIONS,
  SYSTEM_ROLE_DEFINITIONS,
} from "@/lib/permissions/catalog-definitions";
import {
  findRoleByName,
  planKeyMigrations,
  planMappingSync,
  planPermissionSync,
  resolvePermissionIds,
  type IKeyMigration,
} from "@/lib/permissions/seed-plan";

import { db } from "./db";

interface ISeedSummary {
  permissionsCreated: number;
  permissionsUpdated: number;
  rolesChecked: number;
  mappingsAdded: number;
  mappingsRemoved: number;
  businessSettingsCreated: boolean;
  paymentMethodsCreated: number;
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
      paymentMethodsCreated: 0,
    };

    if (!(await orm.BusinessSettings.first())) {
      await orm.BusinessSettings.create({
        name: DEFAULT_BUSINESS_NAME,
        businessType: DEFAULT_BUSINESS_TYPE,
      });
      summary.businessSettingsCreated = true;
    }

    for (const method of DEFAULT_PAYMENT_METHODS) {
      const existing =
        (await orm.PaymentMethod.where({ code: method.code }).first()) ??
        (await orm.PaymentMethod.where({ name: method.name }).first());
      if (!existing) {
        await orm.PaymentMethod.create({ ...method });
        summary.paymentMethodsCreated += 1;
      }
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

    const catalog = await orm.Permission.all();
    const catalogIdByKey = new Map(catalog.map((permission) => [permission.key, permission.id]));
    const idOf = (key: string): string => {
      const id = catalogIdByKey.get(key);
      if (!id) throw new Error(`Seed error: unknown permission ${key}`);
      return id;
    };

    const migrations: IKeyMigration[] = [];
    const retiredIds: string[] = [];
    for (const [retiredKey, replacementKeys] of Object.entries(RETIRED_PERMISSIONS)) {
      const retiredId = catalogIdByKey.get(retiredKey);
      if (!retiredId) continue;
      retiredIds.push(retiredId);
      migrations.push({ fromId: retiredId, replacementIds: replacementKeys.map(idOf) });
    }
    // Narrowed (kept) keys are migrated once: only in the run that creates the trigger key.
    if (permissionPlan.toCreate.some((p) => p.key === NARROWED_PERMISSIONS_TRIGGER)) {
      for (const [oldKey, newKeys] of Object.entries(NARROWED_PERMISSIONS)) {
        migrations.push({ fromId: idOf(oldKey), replacementIds: newKeys.map(idOf) });
      }
    }

    if (migrations.length > 0) {
      // Load the snapshots once and batch the inserts; the plan is computed in memory.
      const [roleMappings, overrides] = await Promise.all([
        orm.RolePermission.all(),
        orm.UserPermissionOverride.all(),
      ]);
      const plan = planKeyMigrations({ migrations, roleMappings, overrides });
      if (plan.roleGrants.length > 0) await orm.RolePermission.createAll(plan.roleGrants);
      if (plan.overrideGrants.length > 0) {
        await orm.UserPermissionOverride.createAll(
          plan.overrideGrants.map((grant) => ({
            userId: grant.userId,
            permissionId: grant.permissionId,
            effect: grant.effect as "granted" | "revoked",
          }))
        );
      }
      // Cascades remove the retired keys' role mappings and user overrides.
      if (retiredIds.length > 0) {
        await orm.Permission.where((p) => p.id.in(retiredIds)).deleteAll();
      }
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
