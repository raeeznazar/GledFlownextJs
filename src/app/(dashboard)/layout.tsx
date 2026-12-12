import type { ReactNode } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { RequireAuth } from "@/components/auth/RequireAuth";

/**
 * Every dashboard page sits behind RequireAuth, which shows only a spinner until the browser
 * session is known, so no page can be part of a static shell. Opt the whole group out of
 * instant-navigation validation instead of flagging each page as dropped.
 */
export const instant = false;

export default function DashboardGroupLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <AppLayout>{children}</AppLayout>
    </RequireAuth>
  );
}
