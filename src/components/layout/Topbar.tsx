"use client";

import { useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Avatar } from "@/components/ui/Avatar";
import { Dropdown } from "@/components/ui/Dropdown";
import { cn } from "@/lib/utils";
import { useLogout } from "@/hooks/use-logout";
import { useAuthStore } from "@/stores/auth-store";

export function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { logout } = useLogout();

  return (
    <header
      className={cn(
        "sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border",
        "bg-background/80 px-4 backdrop-blur-md lg:px-8"
      )}
    >
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
        className="lg:hidden text-ink-muted hover:text-ink"
      >
        <Menu className="size-5" />
      </button>
      <div className="ml-auto flex items-center gap-1.5">
        <ThemeToggle />
        <Dropdown
          align="right"
          label="Account menu"
          trigger={
            <span className="flex items-center gap-2 pl-1">
              <Avatar name={user?.name ?? "Admin"} size="sm" />
            </span>
          }
          items={[
            { label: "Profile", onSelect: () => router.push("/profile") },
            { label: "Settings", onSelect: () => router.push("/settings") },
            { label: "Log out", onSelect: logout, danger: true },
          ]}
        />
      </div>
    </header>
  );
}
