// Project spaces (ADR 0002, phase 1): default layout, saved positions, input clamping.
import assert from "node:assert/strict";
import { layoutSpace, cleanCoord, columnHeaders, SPACE_LIMIT } from "@/lib/spaces/layout";

const tasks = [
  { id: "t1", status: "TODO" as const },
  { id: "t2", status: "TODO" as const },
  { id: "t3", status: "DONE" as const },
  { id: "t4", status: "BLOCKED" as const },
];

// Default layout: columns by status (4) + Files (1), centred; rows go down the column.
const auto = layoutSpace(tasks, [{ id: "f1" }], []);
const at = (k: string) => auto.find((c) => c.key === k)!;
assert.equal(auto.length, 5);
assert.ok(auto.every((c) => c.auto));
assert.equal(at("TASK:t1").x, at("TASK:t2").x, "same status, same column");
assert.ok(at("TASK:t2").y > at("TASK:t1").y, "second card below the first");
assert.ok(at("TASK:t1").x < at("TASK:t4").x && at("TASK:t4").x < at("TASK:t3").x, "To do, Blocked, Done left to right");
assert.ok(at("FILE:f1").x > at("TASK:t3").x, "files on the right");
assert.equal(at("TASK:t1").x + at("FILE:f1").x, 0, "centred");

// Saved positions win, per card; the rest stay in the default layout.
const saved = layoutSpace(tasks, [{ id: "f1" }], [{ kind: "TASK", refId: "t3", x: 9, y: -4 }, { kind: "FILE", refId: "gone", x: 1, y: 1 }]);
const t3 = saved.find((c) => c.key === "TASK:t3")!;
assert.deepEqual([t3.x, t3.y, t3.auto], [9, -4, false]);
assert.equal(saved.length, 5, "a saved position for a deleted item is ignored");

// No files: 4 columns.
assert.deepEqual(columnHeaders(false).map((h) => h.label), ["To do", "In progress", "Blocked", "Done"]);
assert.equal(columnHeaders(true).at(-1)!.label, "Files");

// Input from the client is clamped and must be a finite number.
assert.equal(cleanCoord(1.23456), 1.23);
assert.equal(cleanCoord(1e9), SPACE_LIMIT);
assert.equal(cleanCoord(-1e9), -SPACE_LIMIT);
for (const bad of [NaN, Infinity, "3", null, undefined]) assert.equal(cleanCoord(bad), null);

console.log("spaces: ok");
