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
const VIEW_EXPENSES = "expense:view_own|expense:view_all";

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

/**
 * Permissions that were split into finer ones. The seed gives every role and user override that
 * held the retired key the replacement keys, then deletes the retired row.
 */
export const RETIRED_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  "item:manage": ["item:view", "item:create", "item:edit", "item:deactivate", "item:delete"],
  "transaction:edit": ["transaction:edit_own", "transaction:edit_all"],
  "transaction:cancel": ["transaction:cancel_own", "transaction:cancel_all"],
  "expense:edit": ["expense:edit_own", "expense:edit_all"],
  "expense:cancel": ["expense:cancel_own", "expense:cancel_all"],
  "category:manage": [
    "category:view",
    "category:create",
    "category:edit",
    "category:deactivate",
    "category:delete",
  ],
};

/**
 * Permissions that stay in the catalog but lost scope when expenses and refunds got their own
 * keys: `transaction:create` once covered expenses and refunds, and `transaction:view_*` once
 * granted expense visibility. Nothing is deleted. Roles and user overrides that held the old key
 * are given the keys below, once, in the seed run that introduces `transaction:refund`
 * (see NARROWED_PERMISSIONS_TRIGGER), so re-seeding does not silently drop their access and a
 * later deliberate removal is not re-granted.
 */
export const NARROWED_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  "transaction:create": ["expense:create", "transaction:refund"],
  "transaction:view_own": ["expense:view_own"],
  "transaction:view_all": ["expense:view_all"],
};

/** The permission whose first appearance in the catalog marks the narrowing as not yet applied. */
export const NARROWED_PERMISSIONS_TRIGGER = "transaction:refund";

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  permission("dashboard:view", "View dashboard"),

  permission("transaction:view_own", "View own transactions"),
  permission("transaction:view_all", "View all transactions"),
  permission("transaction:create", "Create income", {
    dependsOn: [VIEW_TRANSACTIONS],
  }),
  permission("transaction:refund", "Refund transactions", { dependsOn: [VIEW_TRANSACTIONS] }),
  permission("transaction:edit_own", "Edit own transactions", { dependsOn: [VIEW_TRANSACTIONS] }),
  permission("transaction:edit_all", "Edit all transactions", { dependsOn: ["transaction:view_all"] }),
  permission("transaction:cancel_own", "Cancel own transactions", { dependsOn: [VIEW_TRANSACTIONS] }),
  permission("transaction:cancel_all", "Cancel all transactions", { dependsOn: ["transaction:view_all"] }),
  permission("transaction:delete", "Delete transactions permanently", { dependsOn: [VIEW_TRANSACTIONS] }),
  permission("transaction:export", "Export transaction list", {
    dependsOn: [VIEW_TRANSACTIONS],
  }),

  permission("expense:view_own", "View own expenses"),
  permission("expense:view_all", "View all expenses"),
  permission("expense:create", "Add expenses", { dependsOn: [VIEW_EXPENSES] }),
  permission("expense:edit_own", "Edit own expenses", { dependsOn: [VIEW_EXPENSES] }),
  permission("expense:edit_all", "Edit all expenses", { dependsOn: ["expense:view_all"] }),
  permission("expense:cancel_own", "Cancel own expenses", { dependsOn: [VIEW_EXPENSES] }),
  permission("expense:cancel_all", "Cancel all expenses", { dependsOn: ["expense:view_all"] }),
  permission("expense:delete", "Delete expenses permanently", { dependsOn: [VIEW_EXPENSES] }),

  permission("customer:view", "View customers"),
  permission("customer:create", "Add customers", { dependsOn: ["customer:view"] }),
  permission("customer:edit", "Edit customers", { dependsOn: ["customer:view"] }),
  permission("customer:delete", "Delete customers permanently", { dependsOn: ["customer:view"] }),
  permission("customer:deactivate", "Deactivate / reactivate customers", {
    dependsOn: ["customer:view"],
  }),

  permission("item:view", "View catalog"),
  permission("item:create", "Add items", { dependsOn: ["item:view"] }),
  permission("item:edit", "Edit items", { dependsOn: ["item:view"] }),
  permission("item:deactivate", "Deactivate / reactivate items", { dependsOn: ["item:view"] }),
  permission("item:delete", "Delete items permanently", { dependsOn: ["item:view"] }),

  permission("category:view", "View categories"),
  permission("category:create", "Add categories", { dependsOn: ["category:view"] }),
  permission("category:edit", "Edit categories and subcategories", { dependsOn: ["category:view"] }),
  permission("category:deactivate", "Deactivate / reactivate categories", {
    dependsOn: ["category:view"],
  }),
  permission("category:delete", "Delete categories permanently", { dependsOn: ["category:view"] }),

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
  { key: "expense", label: "Expenses", modules: ["expense"] },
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
      "expense:view_own",
      "expense:create",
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
