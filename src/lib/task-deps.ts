// lib/task-deps.ts
//
// Task dependencies (ADR 0003): an edge { taskId, dependsOnId } means "taskId
// waits on dependsOnId". Pure, so the cycle rule is testable without a database.

export type DepEdge = { taskId: string; dependsOnId: string };

/**
 * Would adding "taskId waits on dependsOnId" close a loop? It does when
 * dependsOnId already (directly or indirectly) waits on taskId, or they are the same task.
 */
export function wouldCreateCycle(edges: DepEdge[], taskId: string, dependsOnId: string): boolean {
  if (taskId === dependsOnId) return true;
  const waitsOn = new Map<string, string[]>();
  for (const e of edges) waitsOn.set(e.taskId, [...(waitsOn.get(e.taskId) ?? []), e.dependsOnId]);
  const seen = new Set<string>();
  const stack = [dependsOnId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(waitsOn.get(id) ?? []));
  }
  return false;
}
