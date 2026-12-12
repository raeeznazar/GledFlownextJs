"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { useHydrated } from "@/hooks/use-hydrated";
import { navItems, visibleNavItems } from "@/lib/navigation";
import { useAuthStore } from "@/stores/auth-store";
import { Logo } from "@/components/layout/Logo";
import { cn } from "@/lib/utils";

export function Sidebar({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}) {
  const pathname = usePathname();
  const permissions = useAuthStore((state) => state.me?.permissions);
  // The session is persisted in the browser, so the menu is only known after hydration.
  const isHydrated = useHydrated();
  const items = isHydrated ? visibleNavItems(navItems, permissions ?? []) : [];

  const content = (
    <>
      <div className="flex items-center justify-between px-5 pt-6 pb-4">
        <Logo />
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden text-ink-faint hover:text-ink"
        >
          <X className="size-5" />
        </button>
      </div>
      <nav className="flex flex-col gap-0.5 overflow-y-auto px-3 py-3">
        {items.map((item) => {
          const active = pathname === item.href || pathname?.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <div key={item.href} className="flex flex-col gap-0.5">
              <Link
                href={item.href}
                onClick={onCloseMobile}
                className={cn(
                  "group relative flex h-9 items-center gap-3 rounded-[var(--radius-sm)] px-3",
                  "text-[14px] font-medium transition-colors duration-150",
                  active
                    ? cn(
                        "bg-surface-100 text-ink before:absolute before:left-0 before:top-2",
                        "before:bottom-2 before:w-[3px] before:rounded-full before:bg-brand"
                      )
                    : "text-ink-muted hover:bg-surface-100/70 hover:text-ink"
                )}
              >
                <Icon
                  className={cn(
                    "size-[18px] shrink-0 transition-colors",
                    active ? "text-brand" : "text-ink-faint group-hover:text-ink-muted"
                  )}
                  strokeWidth={1.75}
                />
                <span className="truncate">{item.label}</span>
              </Link>
              {item.children && active && (
                <div className="ml-[30px] flex flex-col gap-0.5 border-l border-border pl-3">
                  {item.children.map((child) => {
                    const childActive = pathname === child.href;
                    return (
                      <Link
                        key={child.href}
                        href={child.href}
                        onClick={onCloseMobile}
                        className={cn(
                          "rounded-[var(--radius-sm)] px-3 py-1.5 text-[13px] font-medium transition-colors",
                          childActive
                            ? "text-ink font-semibold"
                            : "text-ink-muted hover:text-ink"
                        )}
                      >
                        {child.label}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:self-stretch",
          "lg:border-r lg:border-border lg:bg-surface-0"
        )}
      >
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-[#0b0c0f]/45 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden
          />
          <aside
            className={cn(
              "absolute left-0 top-0 flex h-full w-[260px] flex-col",
              "bg-surface-0 shadow-md animate-in"
            )}
          >
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
