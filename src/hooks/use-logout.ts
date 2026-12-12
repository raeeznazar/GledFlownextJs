import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { logoutRequest } from '@/services/auth-service';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Signs the user out: revokes the server session, then always clears local state, the query
 * cache and redirects to /login, even if the request fails (the user must never stay signed in
 * locally because the network call failed). The call is awaited before redirecting so the
 * refresh cookie is already cleared when the proxy sees /login.
 */
export function useLogout(): { logout: () => void; isLoggingOut: boolean } {
  const router = useRouter();
  const queryClient = useQueryClient();
  const clearSession = useAuthStore((s) => s.clearSession);

  const { mutate, isPending } = useMutation({
    mutationFn: logoutRequest,
    onSettled: () => {
      clearSession();
      queryClient.clear();
      router.replace('/login');
    },
  });

  const logout = useCallback(() => mutate(), [mutate]);

  return { logout, isLoggingOut: isPending };
}
