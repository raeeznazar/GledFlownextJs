import { api } from '@/services/api/axios';
import { endpoints } from '@/services/api/endpoints';
import type {
  ApiResponse,
  PermissionModule,
  RoleOption,
  StaffDetail,
  StaffUser,
  UserPermissionsView,
} from '@/types';

/** The users endpoint caps a page at 100, so larger businesses are read page by page. */
const STAFF_PAGE_LIMIT = 100;
/** Safety stop so a bad `totalPages` can never loop forever (100 pages = 10,000 users). */
const MAX_STAFF_PAGES = 100;

export interface CreateStaffInput {
  name: string;
  email: string;
  phone?: string;
  roleId: string;
  temporaryPassword: string;
}

export async function fetchStaff(): Promise<StaffUser[]> {
  const users: StaffUser[] = [];
  let totalPages = 1;
  for (let page = 1; page <= Math.min(totalPages, MAX_STAFF_PAGES); page += 1) {
    const { data } = await api.get<ApiResponse<StaffUser[]>>(endpoints.users, {
      params: { page, limit: STAFF_PAGE_LIMIT, sortBy: 'name', sortOrder: 'asc' },
    });
    users.push(...data.data);
    totalPages = data.meta?.totalPages ?? 1;
  }
  return users;
}

export async function fetchStaffMember(id: string): Promise<StaffDetail> {
  const { data } = await api.get<ApiResponse<StaffDetail>>(endpoints.user(id));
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

export interface UpdateStaffInput {
  /** `null` clears the value; a user must keep at least one of email and username. */
  email?: string | null;
  username?: string | null;
  phone?: string | null;
}

/** USR-04 (admin): only the fields present are changed. */
export async function updateStaffMember(id: string, input: UpdateStaffInput): Promise<StaffDetail> {
  const { data } = await api.patch<ApiResponse<StaffDetail>>(endpoints.user(id), input);
  return data.data;
}

/** USR-08 (admin): permanent. The API refuses yourself, the last admin and accounts with activity. */
export async function deleteStaffMember(id: string): Promise<void> {
  await api.delete(endpoints.user(id));
}

export async function deactivateStaffMember(id: string): Promise<void> {
  await api.post(endpoints.userDeactivate(id), {});
}

export async function reactivateStaffMember(id: string): Promise<void> {
  await api.post(endpoints.userReactivate(id), {});
}

/** USR-07: sets a temporary password, signs the user out and forces a change at next login. */
export async function resetStaffPassword(id: string, temporaryPassword: string): Promise<void> {
  await api.post(endpoints.userResetPassword(id), { temporaryPassword });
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
