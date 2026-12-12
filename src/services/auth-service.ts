import { api } from '@/services/api/axios';
import { endpoints } from '@/services/api/endpoints';
import type { ApiResponse } from '@/types';

/** Revokes the server session and clears the refresh-token cookie (`POST /api/auth/logout`). */
export async function logoutRequest(): Promise<void> {
  await api.post<ApiResponse<null>>(endpoints.logout);
}
