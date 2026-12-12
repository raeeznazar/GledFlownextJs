import { LayoutGrid, Receipt, Users, Box, BarChart3, UserCheck, Tags, FileText, Settings, type LucideIcon } from "lucide-react";

import { holdsPermission } from "@/lib/permissions/has-permission";

export interface NavChild {
  label: string;
  href: string;
}

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /**
   * Permission key the user needs to see this entry; `a|b` means either one (the catalog's
   * convention). Omit for entries every signed-in user sees. Display only: the API enforces it.
   */
  permission?: string;
  children?: NavChild[];
}

export const navItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutGrid, permission: "dashboard:view" },
  { label: "Transactions", href: "/transactions", icon: Receipt, permission: "transaction:view_own|transaction:view_all|expense:view_own|expense:view_all" },
  { label: "Customers", href: "/customers", icon: Users, permission: "customer:view" },
  { label: "Categories", href: "/categories", icon: Tags, permission: "category:view" },
  { label: "Products & Services", href: "/products", icon: Box, permission: "item:view" },
  { label: "Staff & Access", href: "/staff", icon: UserCheck, permission: "user:manage" },
  {
    label: "Analytics",
    href: "/analytics",
    icon: BarChart3,
    permission: "analytics:view",
    children: [
      { label: "Overview", href: "/analytics" },
      { label: "Sales", href: "/analytics/sales" },
    ],
  },
  { label: "Reports", href: "/reports", icon: FileText, permission: "report:view" },
  { label: "Settings", href: "/settings", icon: Settings, permission: "settings:manage" },
];

/** The entries a user with these permission keys may see, in menu order. */
export function visibleNavItems(items: readonly NavItem[], permissions: readonly string[]): NavItem[] {
  const granted = new Set(permissions);
  return items.filter((item) => !item.permission || holdsPermission(item.permission, granted));
}
