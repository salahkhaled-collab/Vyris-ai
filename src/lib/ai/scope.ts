// lib/ai/scope.ts
//
// Every Vyris domain model has an `ownerId`, an optional `teamId` (set = shared
// with the team) and a `workspaceId` (ADR 0001). This is the single place that
// turns the caller's scope into the Prisma `where` clause every query reuses,
// so access control lives in one spot instead of being copy-pasted.

export type Scope = {
  userId: string;
  /** The active workspace. Every query is limited to it. */
  workspaceId: string;
  /** The workspace's team when it is a team workspace; null when personal. */
  teamId: string | null;
  /** The caller's role in this workspace, from the same lookup as the rest of the scope. */
  role?: "OWNER" | "ADMIN" | "MEMBER";
};

/**
 * Prisma `where` fragment: records in the active workspace that are the
 * user's own, or shared with the workspace's team. Spread it into a model's
 * `where` clause (it sets `workspaceId` and `OR`, so don't add another `OR`
 * next to it; wrap extra conditions in `AND`).
 */
export function scopeFilter(scope: Scope) {
  const or: Record<string, unknown>[] = [{ ownerId: scope.userId }];
  if (scope.teamId) {
    or.push({ teamId: scope.teamId });
  }
  return { workspaceId: scope.workspaceId, OR: or };
}

/** `where` for records only their owner sees (rules, commitments, chats), in the active workspace. */
export function ownedFilter(scope: Scope, ownerColumn: "ownerId" | "userId" = "ownerId") {
  return { workspaceId: scope.workspaceId, [ownerColumn]: scope.userId };
}

/**
 * The same rule as `scopeFilter`, for one record already loaded by id: it must
 * be in the active workspace, and be the caller's own or shared with the
 * workspace's team.
 */
export function canSeeRecord(
  record: { ownerId: string; teamId: string | null; workspaceId: string | null },
  scope: Scope
): boolean {
  if (record.workspaceId !== scope.workspaceId) return false;
  if (record.ownerId === scope.userId) return true;
  return !!scope.teamId && record.teamId === scope.teamId;
}
