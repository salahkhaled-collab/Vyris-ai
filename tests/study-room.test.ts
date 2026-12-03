// 3D study room layout: desks per course, books by urgency, soonest on top.
import assert from "node:assert/strict";
import { roomLayout, BOOK_COLORS, MAX_BOOKS_PER_DESK } from "@/lib/study-room";

const now = new Date("2026-12-02T10:00:00Z");
const courses = [
  { id: "c1", name: "Calculus I", code: "MATH 101" },
  { id: "c2", name: "Physics", code: null },
];
const a = (id: string, dueAt: string, courseId: string | null, doneAt: string | null = null) => ({ id, title: id, dueAt, courseId, doneAt });

const desks = roomLayout(
  courses,
  [
    a("late", "2026-12-01T10:00:00Z", "c1"),
    a("soon", "2026-12-03T10:00:00Z", "c1"),
    a("far", "2026-12-30T10:00:00Z", "c1"),
    a("done", "2026-12-03T10:00:00Z", "c2", "2026-12-01T00:00:00Z"),
    a("orphan", "2026-12-02T20:00:00Z", null),
    a("gone-course", "2026-12-04T10:00:00Z", "deleted"),
  ],
  now,
  "UTC"
);

assert.deepEqual(desks.map((d) => d.label), ["MATH 101", "Physics", "Other"], "code beats name; Other only when needed");
assert.deepEqual(desks[0].books.map((b) => b.id), ["far", "soon", "late"], "most urgent on top");
assert.deepEqual(desks[0].books.map((b) => b.group), ["later", "week", "overdue"]);
assert.equal(desks[0].books[2].color, BOOK_COLORS.overdue);
assert.ok(desks[0].books[0].y < desks[0].books[2].y, "stacked upwards");
assert.equal(desks[1].books.length, 0, "done work is not on the desk");
assert.deepEqual(desks[2].books.map((b) => b.id).sort(), ["gone-course", "orphan"]);
assert.equal(desks[2].books.find((b) => b.id === "orphan")!.group, "today");

// One row of 3 is centred; a 4th desk starts a new row behind.
const four = roomLayout([1, 2, 3, 4].map((n) => ({ id: `c${n}`, name: `C${n}`, code: null })), [], now, "UTC");
assert.deepEqual(four.map((d) => [d.x, d.z]), [[-3.2, 0], [0, 0], [3.2, 0], [0, -3]]);

// Overflow: only the most urgent are shown, the rest counted.
const many = Array.from({ length: MAX_BOOKS_PER_DESK + 3 }, (_, i) => a(`x${i}`, `2026-12-${String(10 + i).padStart(2, "0")}T10:00:00Z`, "c1"));
const crowded = roomLayout([courses[0]], many, now, "UTC")[0];
assert.equal(crowded.books.length, MAX_BOOKS_PER_DESK);
assert.equal(crowded.hidden, 3);
assert.equal(crowded.books.at(-1)!.id, "x0", "soonest stays on top");

console.log("study-room: ok");
