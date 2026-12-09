export type Scope = {
  userId: string;
  workspaceId: string;
  teamId: string | null;
  role?: "OWNER" | "ADMIN" | "MEMBER";
};

export function scopeFilter(scope: Scope) {
  const or: Record<string, unknown>[] = [{ ownerId: scope.userId }];
  if (scope.teamId) {
    or.push({ teamId: scope.teamId });
  }
  return { workspaceId: scope.workspaceId, OR: or };
}

export function ownedFilter(scope: Scope, ownerColumn: "ownerId" | "userId" = "ownerId") {
  return { workspaceId: scope.workspaceId, [ownerColumn]: scope.userId };
}

export function canSeeRecord(
  record: { ownerId: string; teamId: string | null; workspaceId: string | null },
  scope: Scope
): boolean {
  if (record.workspaceId !== scope.workspaceId) return false;
  if (record.ownerId === scope.userId) return true;
  return !!scope.teamId && record.teamId === scope.teamId;
}
