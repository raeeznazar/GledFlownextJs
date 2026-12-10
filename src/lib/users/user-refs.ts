import type { db } from "@/prisma/db";
import type { UserRefSummary } from "@/lib/users/user-response";

/**
 * Looks up {id, name} for a set of user ids (createdById / deactivatedById are
 * plain id columns, not declared Prisma relations — see contract.prisma). Users
 * are never hard-deleted, so a referenced id always resolves unless it was null.
 */
export async function loadUserRefs(orm: typeof db.orm, ids: Array<string | null | undefined>) {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const refs = new Map<string, UserRefSummary>();
  if (uniqueIds.length === 0) return refs;

  const rows = await orm.public.User.select("id", "name").where((u) => u.id.in(uniqueIds)).all();
  for (const row of rows) {
    refs.set(row.id, { id: row.id, name: row.name });
  }
  return refs;
}
