export type TransactionType = "income" | "expense";

export interface Transaction {
  id: string;
  date: string; // ISO
  time: string; // HH:mm
  customerId: string | null;
  customerName: string;
  categoryId: string;
  categoryName: string;
  type: TransactionType;
  amount: number;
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
  totalSpent: number;
  totalOrders: number;
  lastOrderAt: string | null;
  status: "active" | "inactive";
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  color: string;
  transactionCount: number;
  createdAt: string;
}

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

export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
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
  };
  errors?: Record<string, string[]>;
  code?: string;
}
