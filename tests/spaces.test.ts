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

// Shared docs: a Docs column after Files, matching its header; without files it follows Done.
const withDocs = layoutSpace(tasks, [{ id: "f1" }], [{ kind: "DOC", refId: "d2", x: 5, y: 5 }], [{ id: "d1" }, { id: "d2" }]);
const d1 = withDocs.find((c) => c.key === "DOC:d1")!;
const f1 = withDocs.find((c) => c.key === "FILE:f1")!;
assert.equal(withDocs.length, 7);
assert.ok(d1.auto && d1.x > f1.x, "docs right of files");
assert.deepEqual(columnHeaders(true, true).slice(-2).map((h) => h.label), ["Files", "Docs"]);
assert.equal(columnHeaders(true, true).at(-1)!.x, d1.x, "header sits over the docs column");
assert.equal(d1.x + withDocs.find((c) => c.key === "TASK:t1")!.x, 0, "still centred");
const d2 = withDocs.find((c) => c.key === "DOC:d2")!;
assert.deepEqual([d2.x, d2.y, d2.auto], [5, 5, false], "saved doc position wins");
const docsOnly = layoutSpace(tasks, [], [], [{ id: "d1" }]);
assert.equal(docsOnly.find((c) => c.key === "DOC:d1")!.x, columnHeaders(false, true).at(-1)!.x);
assert.deepEqual(columnHeaders(false, true).at(-1)!.label, "Docs");

// Input from the client is clamped and must be a finite number.
assert.equal(cleanCoord(1.23456), 1.23);
assert.equal(cleanCoord(1e9), SPACE_LIMIT);
assert.equal(cleanCoord(-1e9), -SPACE_LIMIT);
for (const bad of [NaN, Infinity, "3", null, undefined]) assert.equal(cleanCoord(bad), null);

console.log("spaces: ok");
