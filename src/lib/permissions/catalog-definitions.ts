/**
 * Code-managed Phase 1 permission catalog and system roles (spec §4.2 / §4.3).
 * The database is seeded from this file; the API only reads from the database.
 * Array order is the display order inside each module group.
 */
export interface PermissionDefinition {
  key: string;
  module: string;
  label: string;
  operational: boolean;
  /** Each entry is one required group; `a|b` means either satisfies the group. */
  dependsOn: string[];
}

const VIEW_TRANSACTIONS = "transaction:view_own|transaction:view_all";

/** The module is the part of the key before the colon. */
function permission(
  key: string,
  label: string,
  options: { operational?: boolean; dependsOn?: string[] } = {}
): PermissionDefinition {
  return {
    key,
    module: key.split(":")[0]!,
    label,
    operational: options.operational ?? true,
    dependsOn: options.dependsOn ?? [],
  };
}

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  permission("dashboard:view", "View dashboard"),

  permission("transaction:view_own", "View own transactions"),
  permission("transaction:view_all", "View all transactions"),
  permission("transaction:create", "Create income / expense / refund", {
    dependsOn: [VIEW_TRANSACTIONS],
  }),
  permission("transaction:edit", "Edit transactions", { dependsOn: [VIEW_TRANSACTIONS] }),
  permission("transaction:cancel", "Cancel transactions", { dependsOn: [VIEW_TRANSACTIONS] }),
  permission("transaction:export", "Export transaction list", {
    dependsOn: [VIEW_TRANSACTIONS],
  }),

  permission("customer:view", "View customers"),
  permission("customer:create", "Add customers", { dependsOn: ["customer:view"] }),
  permission("customer:edit", "Edit customers", { dependsOn: ["customer:view"] }),
  permission("customer:deactivate", "Deactivate / reactivate customers", {
    dependsOn: ["customer:view"],
  }),

  permission("item:view", "View catalog"),
  permission("item:manage", "Add / edit / deactivate items", { dependsOn: ["item:view"] }),

  permission("category:manage", "Manage categories and subcategories"),

  permission("analytics:view", "View analytics and insights", { operational: false }),

  permission("report:view", "View reports", { operational: false }),
  permission("report:export", "Export reports", {
    operational: false,
    dependsOn: ["report:view"],
  }),

  permission("user:manage", "Manage staff, roles and permissions"),
  permission("role:manage", "Create / edit custom roles", { dependsOn: ["user:manage"] }),

  permission("settings:manage", "Manage business settings"),

  // Day closing (spec section 10, Phase 2). The spec names no keys; these are proposed.
  // Viewing exposes expected cash/UPI/bank totals, so it needs the all-transactions view.
  permission("day_closing:view", "View day closings", { dependsOn: ["transaction:view_all"] }),
  permission("day_closing:manage", "Close a business day", { dependsOn: ["day_closing:view"] }),

  permission("audit:view", "View audit log"),
];

/** Controlled module -> display group mapping. `user` and `role` share one group. */
export const MODULE_GROUPS: readonly { key: string; label: string; modules: string[] }[] = [
  { key: "dashboard", label: "Dashboard", modules: ["dashboard"] },
  { key: "transaction", label: "Transactions", modules: ["transaction"] },
  { key: "customer", label: "Customers", modules: ["customer"] },
  { key: "item", label: "Products & Services", modules: ["item"] },
  { key: "category", label: "Categories", modules: ["category"] },
  { key: "analytics", label: "Analytics", modules: ["analytics"] },
  { key: "report", label: "Reports", modules: ["report"] },
  { key: "user", label: "Staff & Access", modules: ["user", "role"] },
  { key: "settings", label: "Settings", modules: ["settings"] },
  { key: "day_closing", label: "Day Closing", modules: ["day_closing"] },
  { key: "audit", label: "Audit", modules: ["audit"] },
];

export interface SystemRoleDefinition {
  name: string;
  description: string;
  experience: "operations" | "intelligence";
  permissions: readonly string[];
}

export const SYSTEM_ROLE_DEFINITIONS: readonly SystemRoleDefinition[] = [
  {
    name: "Admin",
    description: "Full business access",
    experience: "operations",
    permissions: PERMISSION_DEFINITIONS.map((definition) => definition.key),
  },
  {
    name: "Staff",
    description: "Records daily transactions",
    experience: "operations",
    permissions: [
      "dashboard:view",
      "transaction:view_own",
      "transaction:create",
      "customer:view",
      "customer:create",
      "item:view",
    ],
  },
  {
    name: "CEO",
    description: "Business intelligence and reporting",
    experience: "intelligence",
    permissions: ["analytics:view", "report:view", "report:export"],
  },
];
