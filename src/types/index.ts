export type TransactionType = "income" | "expense";

/** Transaction lifecycle status (TXN-01 `status`). */
export type TransactionStatus = "completed" | "partially_refunded" | "refunded" | "cancelled";

export interface Transaction {
  id: string;
  date: string; // ISO
  time: string; // HH:mm
  customerId: string | null;
  customerName: string;
  categoryId: string;
  categoryName: string;
  subCategoryName?: string;
  type: TransactionType;
  status?: TransactionStatus;
  /** Decimal string, never a JS number. */
  amount: string;
  note?: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  company?: string;
  address?: string;
  notes?: string;
  /** Decimal string, never a JS number. */
  totalSpent: string;
  totalOrders: number;
  lastOrderAt: string | null;
  status: "active" | "inactive";
  createdAt: string;
  /** Only on the detail response: what the caller may do with this customer. */
  allowedActions?: CustomerAction[];
}

export type CustomerAction = "edit" | "deactivate" | "reactivate" | "delete";

export interface Category {
  id: string;
  name: string;
  status: "active" | "inactive";
  sortOrder: number;
  subcategories: Subcategory[];
  createdAt: string;
  /** What the caller may do with this category (permission and current status). */
  allowedActions?: CategoryAction[];
}

export type CategoryAction = "edit" | "deactivate" | "reactivate" | "delete";

export interface Subcategory {
  id: string;
  name: string;
  sortOrder: number;
  status: "active" | "inactive";
}

/** A subcategory in the category detail: `removable` is false while records reference it. */
export interface SubcategoryWithUsage extends Subcategory {
  transactionCount: number;
  itemCount: number;
  removable: boolean;
}

export interface CategoryDetail extends Omit<Category, "subcategories"> {
  subcategories: SubcategoryWithUsage[];
  usage: {
    transactionCount: number;
    itemCount: number;
    activeSubcategoryCount: number;
    lastUsedAt: string | null;
    /** True when nothing references the category, so it can be deleted. */
    removable: boolean;
  };
}

export type CategoryStatusFilter = "active" | "inactive" | "all";

export interface StaffRoleRef {
  id: string;
  name: string;
  experience: "operations" | "intelligence";
}

/** USR-01 list item: a real user account. */
export interface StaffUser {
  id: string;
  name: string;
  email: string | null;
  username: string | null;
  phone: string | null;
  role: StaffRoleRef;
  status: "active" | "inactive";
  lastActiveAt: string | null;
  createdAt: string;
}

/** USR-03 detail: the list fields plus audit and the effective permission keys. */
export interface StaffDetail extends StaffUser {
  mustChangePassword: boolean;
  createdBy: { id: string; name: string } | null;
  updatedAt: string;
  deactivatedAt: string | null;
  deactivatedBy: { id: string; name: string } | null;
  deactivationReason: string | null;
  permissions: string[];
}

/** ROL-01 entry (only the fields the staff screens use). */
export interface RoleOption {
  id: string;
  name: string;
  experience: "operations" | "intelligence";
  status: "active" | "inactive";
}

export interface CatalogPermission {
  key: string;
  label: string;
  operational: boolean;
  /** Each entry is a key, or `a|b` meaning any one of them satisfies it. */
  dependsOn: string[];
}

/** PRM-01 module group. */
export interface PermissionModule {
  key: string;
  label: string;
  permissions: CatalogPermission[];
}

/** USR-08: effective permission keys plus the version needed to save (optimistic locking). */
export interface UserPermissionsView {
  role: StaffRoleRef;
  effective: string[];
  permissionsVersion: number;
}

export interface RevenuePoint {
  label: string;
  value: number;
}

export interface SalesExpensePoint {
  label: string;
  sales: number;
  expenses: number;
}

/** Income by default, expense when the list is filtered to expenses only. */
export interface TypeTotal {
  type: TransactionType;
  amount: string;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  /** Net total of what the filters match (decimal string); lists that report it only. */
  typeTotal?: TypeTotal;
}

export interface AuthSessionUser {
  id: string;
  name: string;
  email: string | null;
  username: string | null;
  phone: string | null;
  status: string;
  mustChangePassword: boolean;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface AuthRole {
  id: string;
  name: string;
  description: string | null;
  experience: "operations" | "intelligence";
  status: string;
}

export interface AuthBusiness {
  id: string;
  name: string;
  businessType: string;
  currency: string;
  timezone: string;
  setupCompleted: boolean;
}

export interface AuthMe {
  user: AuthSessionUser;
  role: AuthRole;
  permissions: string[];
  permissionsVersion: number;
  business: AuthBusiness | null;
}

export interface AuthSessionResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  me: AuthMe;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    /** Transaction list only: net total of everything the filters match. */
    typeTotal?: TypeTotal;
  };
  errors?: Record<string, string[]>;
  code?: string;
}
