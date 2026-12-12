import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/toast';
import { changePasswordRequest, fetchMe, updateProfileRequest } from '@/services/auth-service';
import { useAuthStore } from '@/stores/auth-store';

/** Fresh copy of the signed-in user's profile (the persisted session can be stale). */
export function useProfile() {
  return useQuery({ queryKey: ['profile'], queryFn: fetchMe });
}

/** Errors are shown on the form's fields by the caller, so only success toasts here. */
export function useChangePassword() {
  const { show } = useToast();
  return useMutation({
    mutationFn: changePasswordRequest,
    onSuccess: () =>
      show({
        tone: 'success',
        title: 'Password changed',
        description: 'Your other devices were signed out.',
      }),
  });
}

/** Saves your own email/phone, then reloads the profile and the copy kept in the session store. */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const patchMeUser = useAuthStore((state) => state.patchMeUser);
  const { show } = useToast();
  return useMutation({
    mutationFn: updateProfileRequest,
    onSuccess: async () => {
      // The save already succeeded, so announce it first; a failed reload must not read as a
      // failed update (the profile query refetches on its own later).
      show({ tone: 'success', title: 'Profile updated' });
      try {
        const me = await queryClient.fetchQuery({
          queryKey: ['profile'],
          queryFn: fetchMe,
          staleTime: 0,
        });
        patchMeUser(me.user);
      } catch {
        await queryClient.invalidateQueries({ queryKey: ['profile'] });
      }
    },
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Update failed', description: error.message }),
  });
}
