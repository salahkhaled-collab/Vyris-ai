// "Who did what" (ADR 0002 phase 6): counted actions per person, open tasks, periods.
import assert from "node:assert/strict";
import { contributionOf, contributionSince, summarizeContributions } from "@/lib/contributions";

assert.equal(contributionOf({ verb: "completed", targetKind: "TASK" }), "tasksDone");
assert.equal(contributionOf({ verb: "edited", targetKind: "DOC" }), "docEdits");
assert.equal(contributionOf({ verb: "commented", targetKind: "COMMENT" }), "comments");
assert.equal(contributionOf({ verb: "status", targetKind: "TASK" }), null, "status changes aren't work units");
assert.equal(contributionOf({ verb: "deleted", targetKind: "DOC" }), null);

const now = new Date("2026-12-06T12:00:00Z");
const rows = summarizeContributions(
  [
    { actorId: "a", actorName: "Sara", verb: "completed", targetKind: "TASK" },
    { actorId: "a", actorName: "Sara", verb: "created", targetKind: "DOC" },
    { actorId: "b", actorName: "Omar", verb: "commented", targetKind: "COMMENT" },
    { actorId: "b", actorName: "Omar", verb: "status", targetKind: "TASK" },
    { actorId: null, actorName: null, verb: "completed", targetKind: "TASK" },
  ],
  [
    { personId: "b", personName: "Omar", status: "TODO", dueDate: new Date("2026-12-01") },
    { personId: "b", personName: "Omar", status: "IN_PROGRESS", dueDate: null },
    { personId: "c", personName: "Lina", status: "TODO", dueDate: new Date("2026-12-20") },
    { personId: "c", personName: "Lina", status: "DONE", dueDate: null },
  ],
  now
);
assert.deepEqual(rows.map((r) => r.name), ["Sara", "Omar", "Lina"], "most actions first, then open tasks");
assert.equal(rows[0].tasksDone, 1);
assert.equal(rows[0].docsCreated, 1);
assert.equal(rows[0].total, 2);
assert.equal(rows[1].comments, 1);
assert.equal(rows[1].total, 1, "status change not counted");
assert.equal(rows[1].openTasks, 2);
assert.equal(rows[1].overdue, 1);
assert.equal(rows[2].openTasks, 1, "done tasks aren't open responsibilities");
assert.equal(rows[2].total, 0);

assert.deepEqual(contributionSince("all", now), { range: "all", since: null });
assert.equal(contributionSince("7", now).since!.toISOString(), "2026-11-29T12:00:00.000Z");
assert.equal(contributionSince("bogus", now).range, "30");

console.log("contributions: ok");
