import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createStaffMember,
  deactivateStaffMember,
  fetchPermissionCatalog,
  fetchRoles,
  fetchStaff,
  fetchUserPermissions,
  reactivateStaffMember,
  saveUserPermissions,
} from '@/services/staff-service';
import { useToast } from '@/components/ui/toast';

export function useStaff() {
  return useQuery({ queryKey: ['staff'], queryFn: fetchStaff });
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
