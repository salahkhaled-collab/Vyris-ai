// Documents (ADR 0003 increment 2): plain text, content checks, edit conflicts,
// version window, who sees doc activity, and the doc feed sentences/links.
import assert from "node:assert/strict";
import {
  DOC_CONTENT_MAX_BYTES,
  DOC_TITLE_MAX,
  EMPTY_DOC,
  VERSION_EVERY_MS,
  checkDocContent,
  cleanDocTitle,
  docAccessWhere,
  docEventProject,
  docPreview,
  docText,
  isEditConflict,
  parseBaseUpdatedAt,
  versionDue,
} from "@/lib/docs";
import { eventHref, eventSentence } from "@/lib/activity-format";
import { isCommentTarget, parseCommentCreate } from "@/lib/comments";

// Plain text from Tiptap JSON: blocks on their own lines, marks ignored.
const doc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Plan" }] },
    { type: "paragraph", content: [{ type: "text", text: "Ship " }, { type: "text", marks: [{ type: "bold" }], text: "Friday" }] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "QA" }] }] }] },
  ],
};
assert.equal(docText(doc), "Plan\nShip Friday\nQA");
assert.equal(docText(EMPTY_DOC), "");
assert.equal(docText(null), "");
assert.equal(docText(doc, 4), "Plan");
assert.equal(docPreview("a\n\n  b " + "x".repeat(300)).length, 160);
assert.ok(docPreview("a\n\n  b").startsWith("a b"));

// Titles: trimmed, capped, empty becomes "Untitled".
assert.equal(cleanDocTitle("  Notes "), "Notes");
assert.equal(cleanDocTitle("   "), "Untitled");
assert.equal(cleanDocTitle(undefined), "Untitled");
assert.equal(cleanDocTitle(42), "Untitled");
assert.equal(cleanDocTitle("x".repeat(500)).length, DOC_TITLE_MAX);

// Content must be a Tiptap doc object within the size limit.
assert.deepEqual(checkDocContent(doc), { ok: true });
for (const bad of [null, "doc", [], { type: "paragraph" }, { content: [] }, 5]) {
  const r = checkDocContent(bad);
  assert.ok(!r.ok && r.status === 400, `rejects ${JSON.stringify(bad)}`);
}
const huge = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "é".repeat(DOC_CONTENT_MAX_BYTES / 2) }] }] };
const big = checkDocContent(huge);
assert.ok(!big.ok && big.status === 413, "size counts bytes, not characters");

// Conflicts: the editor's base must equal the stored updatedAt to the millisecond.
const stored = new Date("2026-12-05T10:00:00.123Z");
assert.equal(isEditConflict(stored, parseBaseUpdatedAt(stored.toISOString())!), false);
assert.equal(isEditConflict(stored, parseBaseUpdatedAt("2026-12-05T10:00:00.122Z")!), true);
for (const bad of [undefined, null, "", "yesterday", 123]) assert.equal(parseBaseUpdatedAt(bad), null);

// Version window: one snapshot per author per VERSION_EVERY_MS.
const now = new Date("2026-12-05T12:00:00Z");
assert.equal(versionDue(null, now), true, "first save makes a version");
assert.equal(versionDue(new Date(now.getTime() - 60_000), now), false);
assert.equal(versionDue(new Date(now.getTime() - VERSION_EVERY_MS), now), true);

// Privacy: private docs log outside any project (only the actor sees them).
assert.equal(docEventProject({ visibility: "PRIVATE", projectId: "p1" }), null);
assert.equal(docEventProject({ visibility: "PROJECT", projectId: "p1" }), "p1");
const where = docAccessWhere({ userId: "u1", workspaceId: "w1", teamId: null }) as unknown as { workspaceId: string; OR: object[] };
assert.equal(where.workspaceId, "w1");
assert.deepEqual(where.OR[0], { ownerId: "u1" });
assert.equal((where.OR[1] as { visibility: string }).visibility, "PROJECT");

// Feed: doc events read in plain words and link to the doc.
const sara = { id: "u1", name: "Sara" };
const ev = (over: Record<string, unknown>) =>
  ({ verb: "edited", targetKind: "DOC", targetId: "d1", projectId: null, summary: "Plan", actor: sara, ...over }) as never;
assert.equal(eventSentence(ev({})), "Sara edited 'Plan'");
assert.equal(eventSentence(ev({ verb: "created" })), "Sara created doc 'Plan'");
assert.equal(eventSentence(ev({ verb: "shared", projectId: "p1" })), "Sara shared doc 'Plan'");
assert.equal(eventHref(ev({})), "/docs/d1");
assert.equal(eventHref(ev({ verb: "deleted" })), null, "a deleted doc has nowhere to go");

// Comments accept DOC targets.
assert.ok(isCommentTarget("DOC"));
const c = parseCommentCreate({ targetKind: "DOC", targetId: "d1", body: " hi " });
assert.ok(!("error" in c) && c.targetKind === "DOC" && c.body === "hi");

console.log("docs: ok");
