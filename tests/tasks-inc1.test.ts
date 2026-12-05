// Workspace increment 1 (ADR 0003): task priority/subtask input, dependency
// cycles, comment input and mention filtering, Tasks page view helpers.
import assert from "node:assert/strict";
import { parseTaskCreate, parseTaskPatch } from "@/lib/task-input";
import { wouldCreateCycle } from "@/lib/task-deps";
import { COMMENT_MAX, filterMentions, parseCommentBody, parseCommentCreate } from "@/lib/comments";
import { compareTasks, monthGrid } from "@/lib/task-view";

// --- Task input: priority and parentId ---
const created = parseTaskCreate({ title: " Ship ", priority: "HIGH", parentId: "t1" });
assert.ok(!("error" in created));
assert.equal(created.priority, "HIGH");
assert.equal(created.parentId, "t1");
const plain = parseTaskCreate({ title: "x" });
assert.ok(!("error" in plain));
assert.equal(plain.priority, "MEDIUM", "default priority");
assert.equal(plain.parentId, null);
assert.equal((parseTaskCreate({ title: "x", priority: "urgent" }) as any).error, "invalid_priority");
assert.equal((parseTaskCreate({ title: "x", parentId: 5 }) as any).error, "invalid_parent");
assert.equal((parseTaskCreate({ title: "x", parentId: "a".repeat(101) }) as any).error, "invalid_parent");

assert.deepEqual(parseTaskPatch({ priority: "URGENT" }), { priority: "URGENT" });
assert.equal((parseTaskPatch({ priority: "NOPE" }) as any).error, "invalid_priority");
assert.deepEqual(parseTaskPatch({ status: "DONE" }), { status: "DONE" }, "no priority unless sent");

// --- Dependencies: a waits on b, b waits on c ---
const edges = [
  { taskId: "a", dependsOnId: "b" },
  { taskId: "b", dependsOnId: "c" },
];
assert.equal(wouldCreateCycle(edges, "a", "a"), true, "self");
assert.equal(wouldCreateCycle(edges, "c", "a"), true, "c -> a closes a -> b -> c");
assert.equal(wouldCreateCycle(edges, "b", "a"), true, "direct back edge");
assert.equal(wouldCreateCycle(edges, "a", "c"), false, "shortcut is fine");
assert.equal(wouldCreateCycle(edges, "d", "a"), false, "new task waiting on a chain");
assert.equal(wouldCreateCycle([...edges, { taskId: "c", dependsOnId: "b" }], "x", "a"), false, "existing loop elsewhere doesn't hang");

// --- Comments ---
assert.equal(parseCommentBody("  hi "), "hi");
assert.equal((parseCommentBody("   ") as any).error, "missing_body");
assert.equal((parseCommentBody("x".repeat(COMMENT_MAX + 1)) as any).error, "body_too_long");
const c = parseCommentCreate({ targetKind: "TASK", targetId: "t1", body: "ok @Sara", mentions: ["u1", "u1", 3, "", "u2"] });
assert.ok(!("error" in c));
assert.deepEqual(c.mentions, ["u1", "u2"], "deduped, non-strings dropped");
assert.equal((parseCommentCreate({ targetKind: "BOARD", targetId: "t1", body: "x" }) as any).error, "invalid_target");
assert.equal((parseCommentCreate({ targetKind: "PROJECT", body: "x" }) as any).error, "invalid_target");
assert.deepEqual(filterMentions(["u1", "outsider", "u2"], ["u2", "u1", "u3"]), ["u1", "u2"]);
assert.deepEqual(filterMentions(["u1"], []), [], "personal workspace with nobody else");

// --- View helpers ---
const dec = monthGrid(2026, 11); // December 2026 starts on a Tuesday
assert.equal(dec.length % 7, 0);
assert.equal(dec[0], null);
assert.equal(dec[1], "2026-12-01");
assert.equal(dec.filter(Boolean).length, 31);
const p = { title: "P" };
const t1 = { dueDate: "2026-12-10T00:00:00.000Z", priority: "LOW" as const, project: { title: "B" } };
const t2 = { dueDate: null, priority: "URGENT" as const, project: { title: "A" } };
const t3 = { dueDate: "2026-12-10T00:00:00.000Z", priority: "HIGH" as const, project: p };
assert.deepEqual([t2, t1, t3].sort((a, b) => compareTasks("due", a, b)), [t3, t1, t2], "undated last, then priority");
assert.deepEqual([t1, t3, t2].sort((a, b) => compareTasks("priority", a, b)), [t2, t3, t1]);
assert.deepEqual([t3, t1, t2].sort((a, b) => compareTasks("project", a, b)), [t2, t1, t3]);

console.log("tasks-inc1: ok");
