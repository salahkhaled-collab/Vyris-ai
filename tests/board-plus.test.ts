// Whiteboard additions: AI sticky groups + placement, pending text, votes, tool registration.
import assert from "node:assert/strict";
import { stickyGroup, rightOfContent, MAX_AI_STICKIES, STICKY_COLORS } from "@/lib/board-templates";
import { boardText } from "@/lib/docs";
import { addVotes, clearVotes, voteCounts, type VEl } from "@/lib/board-votes";
import { isWriteTool, summarizeAction } from "@/lib/ai/actions";
import { navigation, studentNavigation } from "@/lib/navigation";

// Sticky groups: frame holds every sticky; bad colours fall back to yellow; capped at 20.
const g = stickyGroup("Ideas", 500, 40, [{ text: "A", color: "green" }, { text: "B", color: "purple" }, { text: "C" }, { text: "D" }, { text: "E" }]);
const frame = g.find((e) => e.type === "frame")!;
const notes = g.filter((e) => e.type === "rectangle");
assert.equal(notes.length, 5);
assert.deepEqual(frame.children, notes.map((n) => n.id));
assert.equal(frame.name, "Ideas");
assert.equal(notes[0].backgroundColor, STICKY_COLORS.green);
assert.equal(notes[1].backgroundColor, STICKY_COLORS.yellow);
assert.ok(notes[4].y! > notes[0].y!, "fifth sticky starts a new row");
assert.equal(stickyGroup("X", 0, 0, Array.from({ length: 30 }, (_, i) => ({ text: String(i) }))).filter((e) => e.type === "rectangle").length, MAX_AI_STICKIES);

// Placement: right of everything, ignoring deleted; empty board starts at 0,0.
assert.deepEqual(rightOfContent([]), { x: 0, y: 0 });
assert.deepEqual(rightOfContent([{ x: 10, y: 50, width: 100 }, { x: 300, y: -20, width: 50 }, { x: 9999, y: 0, width: 1, isDeleted: true }]), { x: 470, y: -20 });

// Pending stickies count as board text (search, AI) before the editor places them.
assert.equal(boardText({ type: "board", elements: [{ type: "text", text: "Old" }], pending: g }), "Old\nA\nB\nC\nD\nE");

// Votes: first vote creates a grouped badge, the next bumps the count, clear removes them.
const sticky: VEl = { id: "s1", type: "rectangle", x: 0, y: 0, width: 180, height: 180, version: 1, groupIds: [] };
const text: VEl = { id: "t1", type: "text", x: 0, y: 0, width: 10, height: 10, version: 1 };
const r1 = addVotes([sticky, text], { s1: true, t1: true });
assert.equal(r1.create.length, 1, "text elements aren't votable");
assert.deepEqual(r1.create[0].groupIds, ["votes-s1"]);
assert.deepEqual(r1.elements[0].groupIds, ["votes-s1"]);
const badge: VEl = { id: "b1", type: "text", x: 136, y: 6, width: 20, height: 20, version: 1, text: "● 1", customData: r1.create[0].customData as Record<string, unknown> };
const r2 = addVotes([...r1.elements, badge], { s1: true });
assert.equal(r2.create.length, 0);
assert.equal(r2.elements.find((e) => e.id === "b1")!.text, "● 2");
assert.equal(voteCounts(r2.elements).get("s1"), 2);
assert.equal(voteCounts(clearVotes(r2.elements)).size, 0);

// The AI tool needs approval and says what it adds; menus have Whiteboards.
assert.equal(isWriteTool("add_board_stickies"), true);
assert.equal(summarizeAction("add_board_stickies", { title: "Ideas", stickies: [{}, {}] }, { doc: "Retro" }), 'Add 2 stickies to board "Retro" in a frame "Ideas"');
for (const nav of [navigation, studentNavigation]) assert.ok(nav.some((grp) => grp.items.some((i) => i.href === "/boards")));

console.log("board-plus: ok");

// Review fixes: the approval card shows exactly what runs.
import { normalizeActionInput } from "@/lib/ai/actions";
const ok = normalizeActionInput("add_board_stickies", { docId: "b", title: "Ideas", stickies: [{ text: " A ", color: "green" }, { text: "B", color: null }] });
assert.ok(ok.ok && JSON.stringify(ok.input.stickies) === JSON.stringify([{ text: "A", color: "green" }, { text: "B" }]));
assert.equal(normalizeActionInput("add_board_stickies", { docId: "b", title: "x", stickies: Array.from({ length: 21 }, () => ({ text: "x" })) }).ok, false);
assert.equal(normalizeActionInput("add_board_stickies", { docId: "b", title: "x", stickies: [{ text: "" }] }).ok, false);
assert.equal(normalizeActionInput("add_board_stickies", { docId: "b", title: "x", stickies: [{ text: "y".repeat(201) }] }).ok, false);
assert.equal(normalizeActionInput("add_board_stickies", { docId: "b", title: "x", stickies: [{ text: "y", color: "purple" }] }).ok, false);
assert.equal(normalizeActionInput("add_board_stickies", { docId: "b", title: "x", stickies: [] }).ok, false);
console.log("board-plus review fixes: ok");
