'use client';

import { useState } from 'react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Checkbox } from '@/components/ui/Checkbox';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  usePermissionCatalog,
  useSaveUserPermissions,
  useUserPermissions,
} from '@/hooks/use-staff';
import type { PermissionModule, StaffUser, UserPermissionsView } from '@/types';
import { isPermissionLocked, togglePermission } from './permission-selection';

interface PermissionsDrawerProps {
  member: StaffUser | null;
  onClose: () => void;
}

/** Remounts the body per member so its state starts from that member's permissions. */
export function PermissionsDrawer({ member, onClose }: PermissionsDrawerProps) {
  return <PermissionsDrawerBody key={member?.id ?? 'none'} member={member} onClose={onClose} />;
}

function PermissionsDrawerBody({ member, onClose }: PermissionsDrawerProps) {
  const catalogQuery = usePermissionCatalog();
  const permissionsQuery = useUserPermissions(member?.id);
  const isLoading = catalogQuery.isLoading || permissionsQuery.isLoading;
  const isError = catalogQuery.isError || permissionsQuery.isError;
  const save = useSaveUserPermissions();
  // null until the user edits: the server's effective permissions are the starting point.
  const [edited, setEdited] = useState<string[] | null>(null);
  const view = permissionsQuery.data;
  const modules = catalogQuery.data;
  const selected = edited ?? view?.effective ?? [];

  const handleSave = () => {
    if (!member || !view) return;
    save.mutate(
      { id: member.id, permissions: selected, permissionsVersion: view.permissionsVersion },
      { onSuccess: onClose },
    );
  };

  return (
    <Drawer
      open={Boolean(member)}
      onClose={onClose}
      title={member ? `Permissions — ${member.name}` : 'Permissions'}
      footer={
        member && view && modules ? (
          <>
            <Button variant="outline" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button className="flex-1" loading={save.isPending} onClick={handleSave}>
              Save Permissions
            </Button>
          </>
        ) : undefined
      }
    >
      {member && isLoading && <Skeleton className="h-[240px] w-full" />}
      {member && isError && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-body-sm text-ink-muted">Permissions could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void catalogQuery.refetch();
              void permissionsQuery.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {member && modules && view && (
        <PermissionsEditor
          member={member}
          modules={modules}
          view={view}
          selected={selected}
          onChange={setEdited}
        />
      )}
    </Drawer>
  );
}

interface PermissionsEditorProps {
  member: StaffUser;
  modules: PermissionModule[];
  view: UserPermissionsView;
  selected: string[];
  onChange: (next: string[]) => void;
}

function PermissionsEditor({ member, modules, view, selected, onChange }: PermissionsEditorProps) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3 border-b border-border pb-5">
        <Avatar name={member.name} />
        <div className="flex flex-col">
          <p className="text-body-sm font-semibold text-ink">{member.name}</p>
          <p className="text-caption text-ink-muted">{view.role.name}</p>
        </div>
      </div>
      <p className="text-body-sm leading-relaxed text-ink-muted">
        Permissions control which menus and actions {member.name.split(' ')[0]} sees — a hidden item
        is not just disabled, it is absent from their app entirely.
      </p>
      {modules.map(module => (
        <div key={module.key} className="flex flex-col gap-3 border-b border-border pb-5">
          <p className="text-body-sm font-semibold text-ink">{module.label}</p>
          <div className="flex flex-col gap-2.5">
            {module.permissions.map(permission => (
              <Checkbox
                key={permission.key}
                checked={selected.includes(permission.key)}
                disabled={isPermissionLocked(permission, view.role.experience)}
                onChange={() => onChange(togglePermission(selected, permission.key, modules))}
                label={permission.label}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
