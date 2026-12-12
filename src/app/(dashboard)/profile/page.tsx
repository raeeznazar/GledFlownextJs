"use client";

import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { EditProfileModal } from "@/components/features/profile/EditProfileModal";
import { ChangePasswordCard } from "@/components/features/profile/ChangePasswordCard";
import { PageHeader } from "@/components/layout/PageHeader";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useProfile } from "@/hooks/use-profile";
import { formatDateTime } from "@/lib/utils";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="break-words text-body-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

export default function ProfilePage() {
  const { data, isLoading, isError, refetch } = useProfile();
  const [editing, setEditing] = useState(false);

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  if (isError || !data) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-body text-ink-muted">Could not load your profile.</p>
        <Button variant="outline" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const { user, role, business } = data;
  const isActive = user.status === "active";

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader title="Profile" description="Your account details and password." />

      <Card>
        <CardHeader className="flex items-center justify-between">
          <CardTitle>Your details</CardTitle>
          <Button variant="outline" size="sm" leftIcon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>
            Edit
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} size="lg" />
            <div className="flex flex-col gap-1">
              <p className="text-body font-semibold text-ink">{user.name}</p>
              <div className="flex gap-2">
                <Badge tone="brand">{role.name}</Badge>
                <Badge tone={isActive ? "success" : "neutral"}>{isActive ? "Active" : "Inactive"}</Badge>
              </div>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            <Detail label="Email">{user.email ?? "—"}</Detail>
            <Detail label="Username">{user.username ?? "—"}</Detail>
            <Detail label="Phone">{user.phone ?? "—"}</Detail>
            <Detail label="Role">{role.name}</Detail>
            <Detail label="Experience">
              <span className="capitalize">{role.experience}</span>
            </Detail>
            <Detail label="Last active">
              {user.lastActiveAt ? formatDateTime(user.lastActiveAt) : "—"}
            </Detail>
            {business ? <Detail label="Business">{business.name}</Detail> : null}
          </dl>
        </CardContent>
      </Card>

      <ChangePasswordCard />
      {editing ? <EditProfileModal user={user} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}
