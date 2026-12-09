import type { Scope } from "@/lib/ai/scope";

export function mayDelete(
  record: { ownerId: string },
  caller: { id: string; accessLevel: "ADMIN" | "MEMBER" | null }
): boolean {
  return record.ownerId === caller.id || caller.accessLevel === "ADMIN";
}

export async function callerMayDelete(scope: Scope, record: { ownerId: string }): Promise<boolean> {
  if (record.ownerId === scope.userId) return true;
  const admin = scope.role === "OWNER" || scope.role === "ADMIN";
  return mayDelete(record, { id: scope.userId, accessLevel: admin ? "ADMIN" : "MEMBER" });
}
