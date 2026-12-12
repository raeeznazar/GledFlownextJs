import { api } from '@/services/api/axios';
import { endpoints } from '@/services/api/endpoints';
import type { ApiResponse, AuthMe } from '@/types';

/** Revokes the server session and clears the refresh-token cookie (`POST /api/auth/logout`). */
export async function logoutRequest(): Promise<void> {
  await api.post<ApiResponse<null>>(endpoints.logout);
}

/** The signed-in user's current profile, role and permissions (`GET /api/auth/me`). */
export async function fetchMe(): Promise<AuthMe> {
  const { data } = await api.get<ApiResponse<AuthMe>>(endpoints.me);
  return data.data;
}

export interface UpdateProfileInput {
  /** `null` clears the value; you must keep at least one of email and username. */
  email?: string | null;
  phone?: string | null;
  /** Required by the server whenever `email` changes. */
  currentPassword?: string;
}

/** Updates your own email and/or phone (`PATCH /api/auth/me`). */
export async function updateProfileRequest(input: UpdateProfileInput): Promise<void> {
  await api.patch(endpoints.me, input);
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

/** Changes your own password; every other session is signed out (`POST /api/auth/change-password`). */
export async function changePasswordRequest(input: ChangePasswordInput): Promise<void> {
  await api.post(endpoints.changePassword, input);
}
