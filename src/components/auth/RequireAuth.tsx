"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/hooks/use-hydrated";
import { restoreSession } from "@/services/api/axios";
import { useAuthStore } from "@/stores/auth-store";
import { Loader2 } from "lucide-react";

export function RequireAuth({ children }: { children: ReactNode }) {
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const sessionChecked = useAuthStore((s) => s.sessionChecked);
  const hydrated = useHydrated();

  // The access token lives in memory only, so a fresh page load restores the session through
  // the httpOnly refresh cookie before deciding whether to send the user to login.
  useEffect(() => {
    if (hydrated && !sessionChecked) void restoreSession();
  }, [hydrated, sessionChecked]);

  useEffect(() => {
    if (hydrated && sessionChecked && !isAuthenticated) {
      router.replace("/login");
    }
  }, [hydrated, sessionChecked, isAuthenticated, router]);

  if (!hydrated || !isAuthenticated) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-brand" />
      </div>
    );
  }

  return <>{children}</>;
}
