"use client";

import Link from "next/link";
import { Building2, LogOut, Moon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ComingSoon } from "@/components/layout/ComingSoon";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { useLogout } from "@/hooks/use-logout";
import { useAuthStore } from "@/stores/auth-store";

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const roleName = useAuthStore((s) => s.me?.role.name);
  const { logout, isLoggingOut } = useLogout();

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Settings"
        description="Manage your account and app preferences."
      />

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Avatar name={user?.name ?? "?"} size="lg" />
            <div className="flex flex-col">
              <p className="text-body font-semibold text-ink">{user?.name}</p>
              <p className="text-body-sm text-ink-muted">{user?.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {user && (
              <Badge tone="brand" className="capitalize">
                {roleName}
              </Badge>
            )}
            <Link href="/profile" className="text-body-sm font-medium text-brand">
              View profile
            </Link>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Moon className="size-4 text-ink-muted" />
            <div className="flex flex-col">
              <p className="text-body-sm font-semibold text-ink">Theme</p>
              <p className="text-caption text-ink-muted">
                Switch between light and dark mode. Your choice is remembered on this device.
              </p>
            </div>
          </div>
          <ThemeToggle />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Session</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <p className="text-body-sm text-ink-muted">Sign out of Gled Flow on this device.</p>
          <Button variant="outline" leftIcon={<LogOut className="size-4" />} onClick={logout} disabled={isLoggingOut}>
            Log out
          </Button>
        </CardContent>
      </Card>

      <ComingSoon
        icon={Building2}
        title="Business settings coming soon"
        description="Business profile, billing details, invoice numbering, and notification preferences are on the roadmap."
      />
    </div>
  );
}
