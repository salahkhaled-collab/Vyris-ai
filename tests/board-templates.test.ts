// Miro-style whiteboard building blocks: stickies, templates, sticky -> task titles.
import assert from "node:assert/strict";
import { sticky, template, TEMPLATES, STICKY_COLORS, STICKY_SIZE, taskTitleFromText } from "@/lib/board-templates";

const s = sticky(10, 20, "green", "Call the TA");
assert.equal(s.type, "rectangle");
assert.equal(s.backgroundColor, STICKY_COLORS.green);
assert.equal(s.width, STICKY_SIZE);
assert.deepEqual(s.label, { text: "Call the TA", fontSize: 20, textAlign: "center", verticalAlign: "middle" });
assert.equal(sticky(0, 0).label, undefined, "an empty sticky has no label until you type");

for (const t of TEMPLATES) {
  const els = template(t.id, 100, 50);
  const ids = els.map((e) => e.id).filter(Boolean) as string[];
  assert.equal(new Set(ids).size, ids.length, `${t.id}: unique ids`);
  for (const f of els.filter((e) => e.type === "frame")) {
    for (const c of f.children as string[]) assert.ok(ids.includes(c), `${t.id}: frame child ${c} exists`);
  }
  for (const a of els.filter((e) => e.type === "arrow" && e.start)) {
    assert.ok(ids.includes((a.start as { id: string }).id) && ids.includes((a.end as { id: string }).id), `${t.id}: arrow ends exist`);
  }
  assert.ok(els.every((e) => typeof e.x === "number" && typeof e.y === "number" && e.x >= 100 - 30 && e.y >= 50 - 30), `${t.id}: placed from the given corner`);
}
assert.deepEqual(template("retro").filter((e) => e.type === "frame").map((e) => e.name), ["Went well", "To improve", "Actions"]);
assert.deepEqual(template("kanban").filter((e) => e.type === "frame").map((e) => e.name), ["To do", "Doing", "Done"]);
assert.equal(template("mindmap").filter((e) => e.type === "arrow").length, 4);

assert.equal(taskTitleFromText("  Book\n the   room "), "Book the room");
assert.equal(taskTitleFromText("   "), null);
assert.equal(taskTitleFromText("x".repeat(300))!.length, 200);

console.log("board-templates: ok");
