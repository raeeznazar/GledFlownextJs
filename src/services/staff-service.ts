import { api } from '@/services/api/axios';
import { endpoints } from '@/services/api/endpoints';
import type {
  ApiResponse,
  PermissionModule,
  RoleOption,
  StaffUser,
  UserPermissionsView,
} from '@/types';

/** The users endpoint caps a page at 100; a business this size fits on one. */
const STAFF_PAGE_LIMIT = 100;

export interface CreateStaffInput {
  name: string;
  email: string;
  phone?: string;
  roleId: string;
  temporaryPassword: string;
}

export async function fetchStaff(): Promise<StaffUser[]> {
  const { data } = await api.get<ApiResponse<StaffUser[]>>(endpoints.users, {
    params: { limit: STAFF_PAGE_LIMIT, sortBy: 'name', sortOrder: 'asc' },
  });
  return data.data;
}

export async function fetchRoles(): Promise<RoleOption[]> {
  const { data } = await api.get<ApiResponse<RoleOption[]>>(endpoints.roles);
  return data.data.filter(role => role.status === 'active');
}

export async function createStaffMember(input: CreateStaffInput): Promise<StaffUser> {
  const { data } = await api.post<ApiResponse<StaffUser>>(endpoints.users, input);
  return data.data;
}

export async function deactivateStaffMember(id: string): Promise<void> {
  await api.post(endpoints.userDeactivate(id), {});
}

export async function reactivateStaffMember(id: string): Promise<void> {
  await api.post(endpoints.userReactivate(id), {});
}

export async function fetchPermissionCatalog(): Promise<PermissionModule[]> {
  const { data } = await api.get<ApiResponse<{ modules: PermissionModule[] }>>(
    endpoints.permissionCatalog,
  );
  return data.data.modules;
}

export async function fetchUserPermissions(id: string): Promise<UserPermissionsView> {
  const { data } = await api.get<ApiResponse<UserPermissionsView>>(endpoints.userPermissions(id));
  return data.data;
}

export async function saveUserPermissions(
  id: string,
  permissions: string[],
  permissionsVersion: number,
): Promise<void> {
  await api.put(endpoints.userPermissions(id), { permissions, permissionsVersion });
}
