import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createStaffMember,
  deactivateStaffMember,
  deleteStaffMember,
  resetStaffPassword,
  fetchPermissionCatalog,
  fetchRoles,
  fetchStaff,
  fetchStaffMember,
  fetchUserPermissions,
  reactivateStaffMember,
  saveUserPermissions,
  updateStaffMember,
  type UpdateStaffInput,
} from '@/services/staff-service';
import { useToast } from '@/components/ui/toast';

export function useStaff() {
  return useQuery({ queryKey: ['staff'], queryFn: fetchStaff });
}

export function useStaffMember(id: string) {
  return useQuery({ queryKey: ['staff', 'detail', id], queryFn: () => fetchStaffMember(id) });
}

export function useRoles() {
  return useQuery({ queryKey: ['roles'], queryFn: fetchRoles });
}

export function usePermissionCatalog() {
  return useQuery({
    queryKey: ['permission-catalog'],
    queryFn: fetchPermissionCatalog,
    staleTime: Infinity,
  });
}

export function useUserPermissions(id: string | undefined) {
  return useQuery({
    queryKey: ['staff', id, 'permissions'],
    queryFn: () => fetchUserPermissions(id as string),
    enabled: Boolean(id),
    // Always read the current version before editing: saving a stale one is rejected.
    gcTime: 0,
  });
}

export function useCreateStaffMember() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: createStaffMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff'] });
      show({ tone: 'success', title: 'Staff member added' });
    },
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Could not add staff', description: error.message }),
  });
}

export function useUpdateStaffMember() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateStaffInput }) =>
      updateStaffMember(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff'] });
      show({ tone: 'success', title: 'Staff member updated' });
    },
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Update failed', description: error.message }),
  });
}

export function useDeleteStaffMember() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: deleteStaffMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff'] });
      show({ tone: 'info', title: 'Staff member deleted' });
    },
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Delete failed', description: error.message }),
  });
}

export function useSetStaffActive() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      active ? reactivateStaffMember(id) : deactivateStaffMember(id),
    onSuccess: (_result, { active }) => {
      queryClient.invalidateQueries({ queryKey: ['staff'] });
      show({
        tone: 'info',
        title: active ? 'Staff member reactivated' : 'Staff member deactivated',
      });
    },
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Update failed', description: error.message }),
  });
}

export function useSaveUserPermissions() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: ({
      id,
      permissions,
      permissionsVersion,
    }: {
      id: string;
      permissions: string[];
      permissionsVersion: number;
    }) => saveUserPermissions(id, permissions, permissionsVersion),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff'] });
      show({ tone: 'success', title: 'Permissions updated' });
    },
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Permissions not saved', description: error.message }),
  });
}

/** The caller shows the new password once; the hook only reports failures. */
export function useResetStaffPassword() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: ({ id, temporaryPassword }: { id: string; temporaryPassword: string }) =>
      resetStaffPassword(id, temporaryPassword),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['staff'] }),
    onError: (error: Error) =>
      show({ tone: 'danger', title: 'Could not reset password', description: error.message }),
  });
}
