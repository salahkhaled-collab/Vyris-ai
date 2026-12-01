import type { Scope } from "@/lib/ai/scope";

/**
 * Who may delete a record shared with the team: its owner, or a team admin.
 * Pure rule, kept separate so it can be tested without a database.
 */
export function mayDelete(
  record: { ownerId: string },
  caller: { id: string; accessLevel: "ADMIN" | "MEMBER" | null }
): boolean {
  return record.ownerId === caller.id || caller.accessLevel === "ADMIN";
}

/**
 * `mayDelete` for the signed-in user, using the role from the SAME scope that
 * confirmed they can see the record. Reading the role again separately would
 * let a workspace switch in between turn a member into an admin.
 */
export async function callerMayDelete(scope: Scope, record: { ownerId: string }): Promise<boolean> {
  if (record.ownerId === scope.userId) return true;
  const admin = scope.role === "OWNER" || scope.role === "ADMIN";
  return mayDelete(record, { id: scope.userId, accessLevel: admin ? "ADMIN" : "MEMBER" });
}
