"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { ResetPasswordButton } from "@/components/features/staff/ResetPasswordButton";
import { EditStaffModal } from "@/components/features/staff/EditStaffModal";
import { PermissionsDrawer } from "@/components/features/staff/PermissionsDrawer";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import {
  useDeleteStaffMember,
  usePermissionCatalog,
  useSetStaffActive,
  useStaffMember,
} from "@/hooks/use-staff";
import { useAuthStore } from "@/stores/auth-store";
import { formatDateTime } from "@/lib/utils";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="break-words text-body-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

export default function StaffDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data: member, isLoading, isError, refetch } = useStaffMember(params.id);
  const { data: catalog } = usePermissionCatalog();
  const setActive = useSetStaffActive();
  const deleteStaff = useDeleteStaffMember();
  const { ask, dialog } = useConfirmAction();
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const currentUserId = useAuthStore((state) => state.user?.id);

  // Next keeps hidden pages alive (cacheComponents): close the drawer when leaving.
  useLayoutEffect(() => () => {
    setPermissionsOpen(false);
    setEditOpen(false);
  }, []);

  const goBack = () => router.push("/staff");

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  if (isError || !member) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-body text-ink-muted">Could not load this staff member.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={goBack}>
            Back to Staff
          </Button>
          <Button variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const isActive = member.status === "active";
  const granted = new Set(member.permissions);
  // Modules in catalogue order, each with only the permissions this person holds.
  const grantedByModule = (catalog ?? [])
    .map((module) => ({
      key: module.key,
      label: module.label,
      permissions: module.permissions.filter((permission) => granted.has(permission.key)),
    }))
    .filter((module) => module.permissions.length > 0);

  const handleToggle = () =>
    ask(
      isActive
        ? {
            title: `Deactivate ${member.name}?`,
            description: "They will be signed out and unable to log in until reactivated.",
            run: (done) =>
              setActive.mutate({ id: member.id, active: false }, { onSettled: done }),
          }
        : {
            title: `Reactivate ${member.name}?`,
            description: "They will be able to log in again.",
            tone: "brand",
            run: (done) =>
              setActive.mutate({ id: member.id, active: true }, { onSettled: done }),
          },
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={goBack}
            aria-label="Back to staff"
            className="flex items-center justify-center rounded-[var(--radius-full)] border border-border bg-card p-2 text-ink-muted transition-colors hover:bg-surface-100 hover:text-ink"
          >
            <ArrowLeft className="size-4" />
          </button>
          <Avatar name={member.name} size="md" />
          <div className="flex flex-col gap-0.5">
            <h1 className="text-h2 text-ink">{member.name}</h1>
            <p className="text-body-sm text-ink-muted">{member.role.name}</p>
          </div>
          <Badge tone={isActive ? "success" : "neutral"}>{isActive ? "Active" : "Inactive"}</Badge>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            leftIcon={<Pencil className="size-4" />}
            onClick={() => setEditOpen(true)}
          >
            Edit
          </Button>
          <Button
            variant="outline"
            leftIcon={<KeyRound className="size-4" />}
            onClick={() => setPermissionsOpen(true)}
          >
            Permissions
          </Button>
          {/* The API refuses a self-reset (people change their own password elsewhere). */}
          {member.id !== currentUserId && (
            <ResetPasswordButton userId={member.id} userName={member.name} />
          )}
          <Button
            variant="outline"
            leftIcon={isActive ? <PowerOff className="size-4" /> : <Power className="size-4" />}
            disabled={setActive.isPending}
            onClick={handleToggle}
          >
            {isActive ? "Deactivate" : "Reactivate"}
          </Button>
          {/* The API refuses deleting yourself. */}
          {member.id !== currentUserId && (
            <Button
              variant="danger"
              leftIcon={<Trash2 className="size-4" />}
              onClick={() =>
                ask({
                  title: `Delete ${member.name}?`,
                  description:
                    "The account is permanently removed. Users who have recorded activity cannot be deleted; deactivate them instead.",
                  tone: "danger",
                  run: (done) =>
                    deleteStaff.mutate(member.id, { onSuccess: goBack, onSettled: done }),
                })
              }
            >
              Delete
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
                <Detail label="Email">{member.email ?? "—"}</Detail>
                <Detail label="Username">{member.username ?? "—"}</Detail>
                <Detail label="Phone">{member.phone ?? "—"}</Detail>
                <Detail label="Role">{member.role.name}</Detail>
                <Detail label="Experience">
                  <span className="capitalize">{member.role.experience}</span>
                </Detail>
                <Detail label="Password">
                  {member.mustChangePassword ? "Must change at next login" : "Set"}
                </Detail>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Permissions</CardTitle>
            </CardHeader>
            <CardContent>
              {grantedByModule.length === 0 ? (
                <p className="text-body-sm text-ink-muted">No permissions granted.</p>
              ) : (
                <div className="flex flex-col gap-4">
                  {grantedByModule.map((module) => (
                    <div key={module.key} className="flex flex-col gap-2">
                      <p className="text-caption font-semibold uppercase tracking-wide text-ink-faint">
                        {module.label}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {module.permissions.map((permission) => (
                          <Badge key={permission.key} tone="neutral">
                            {permission.label}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle>Activity</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-5">
              <Detail label="Last active">
                {member.lastActiveAt ? formatDateTime(member.lastActiveAt) : "Never"}
              </Detail>
              <Detail label="Member since">{formatDateTime(member.createdAt)}</Detail>
              <Detail label="Added by">{member.createdBy?.name ?? "—"}</Detail>
              <Detail label="Last updated">{formatDateTime(member.updatedAt)}</Detail>
              {!isActive && (
                <>
                  <Detail label="Deactivated">
                    {member.deactivatedAt ? formatDateTime(member.deactivatedAt) : "—"}
                    {member.deactivatedBy ? ` by ${member.deactivatedBy.name}` : ""}
                  </Detail>
                  {member.deactivationReason ? (
                    <Detail label="Reason">{member.deactivationReason}</Detail>
                  ) : null}
                </>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>

      <PermissionsDrawer
        member={permissionsOpen ? member : null}
        onClose={() => setPermissionsOpen(false)}
      />
      {editOpen ? <EditStaffModal member={member} onClose={() => setEditOpen(false)} /> : null}
      {dialog}
    </div>
  );
}
