import { useCallback, useMemo } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { holdsPermission } from "@/lib/permissions/has-permission";
import { useHydrated } from "./use-hydrated";

/**
 * `can(requirement)` for hiding UI the user may not use (`a|b` means either key). It is false
 * until the persisted session has hydrated, so gated sections never flash and then vanish.
 * Display only: every API route checks the permission again.
 */
export function useCan(): (requirement: string) => boolean {
  const permissions = useAuthStore((state) => state.me?.permissions);
  const isHydrated = useHydrated();
  const granted = useMemo(
    () => new Set(isHydrated ? (permissions ?? []) : []),
    [isHydrated, permissions],
  );
  return useCallback((requirement) => holdsPermission(requirement, granted), [granted]);
}
