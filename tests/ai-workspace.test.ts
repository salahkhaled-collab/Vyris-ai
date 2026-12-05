// AI across the workspace (ADR 0003 increment 6): doc writing format, approval rules for the new write tools.
import assert from "node:assert/strict";
import { textToDoc, docText } from "@/lib/docs";
import { isWriteTool, normalizeActionInput, summarizeAction, MAX_FIELD_CHARS } from "@/lib/ai/actions";
import { VYRIS_TOOLS } from "@/lib/ai/tools";

// textToDoc: headings, bullets, paragraphs; text round-trips for search and the AI.
const d = textToDoc("# Summary\n\nWe shipped boards.\n- Stickies\n- Templates\n\n## Next\r\nAI tools");
const types = d.content.map((n) => (n as { type: string }).type);
assert.deepEqual(types, ["heading", "paragraph", "bulletList", "heading", "paragraph"]);
assert.equal((d.content[2] as { content: unknown[] }).content.length, 2);
assert.equal((d.content[3] as { attrs: { level: number } }).attrs.level, 2);
assert.ok(docText(d).includes("Templates") && docText(d).includes("AI tools"));
assert.deepEqual(textToDoc("   ").content, [{ type: "paragraph" }]);

// New tools exist; reads run freely, writes need approval.
const names = VYRIS_TOOLS.map((t) => t.name as string);
for (const n of ["get_docs", "read_doc", "get_activity", "add_comment", "create_doc"]) assert.ok(names.includes(n), n);
assert.equal(isWriteTool("add_comment"), true);
assert.equal(isWriteTool("create_doc"), true);
assert.equal(isWriteTool("read_doc"), false);
assert.equal(isWriteTool("get_activity"), false);

// Long bodies allowed up to their own caps; other fields keep the normal cap; enum checked.
const long = "x".repeat(5000);
assert.equal(normalizeActionInput("create_doc", { title: "Plan", body: long }).ok, true);
assert.equal(normalizeActionInput("create_doc", { title: "Plan", body: "x".repeat(8001) }).ok, false);
assert.equal(normalizeActionInput("create_doc", { title: "t".repeat(MAX_FIELD_CHARS + 1), body: "ok" }).ok, false, "title keeps the normal cap");
assert.equal(normalizeActionInput("add_comment", { targetKind: "task", targetId: "x", body: "x".repeat(4000) }).ok, true);
assert.equal(normalizeActionInput("add_comment", { targetKind: "task", targetId: "x", body: "x".repeat(4001) }).ok, false);
assert.equal(normalizeActionInput("add_comment", { targetKind: "email", targetId: "x", body: "hi" }).ok, false);
const n = normalizeActionInput("add_comment", { targetKind: " doc ", targetId: "x", body: "hi" });
assert.ok(n.ok && n.input.targetKind === "DOC");
assert.equal(normalizeActionInput("create_task", { title: long }).ok, false, "other tools keep the 1000 cap");

// Summaries name the target the user is approving.
assert.equal(summarizeAction("add_comment", { targetKind: "TASK" }, { task: "Write brief" }), 'Comment on task "Write brief"');
assert.equal(summarizeAction("add_comment", { targetKind: "DOC" }, { doc: "Notes" }), 'Comment on doc "Notes"');
assert.equal(summarizeAction("create_doc", { title: "Weekly summary" }), 'Create doc "Weekly summary", private');
assert.equal(summarizeAction("create_doc", { title: "Plan" }, { project: "Launch" }), 'Create doc "Plan", shared with "Launch"');

console.log("ai-workspace: ok");

// Review fix: a long field that isn't text is refused (it would bypass every cap).
assert.equal(normalizeActionInput("create_doc", { title: "x", body: { huge: "y".repeat(50_000) } }).ok, false);
console.log("ai-workspace review fixes: ok");

// Rate-limit retry: only when a full call still fits after waiting.
import { canRetryAfter } from "@/lib/ai/assistant";
assert.equal(canRetryAfter(24_000, 38_000), true);
assert.equal(canRetryAfter(24_000, 30_000), false);
assert.equal(canRetryAfter(45_000, 120_000), false);
console.log("ai retry: ok");

// Optional ids in the new tools accept null (strict providers reject null for a plain "string").
const schemaOf = (n: string) => (VYRIS_TOOLS.find((t) => t.name === n)!.input_schema as { properties: Record<string, { type: unknown }> }).properties;
assert.deepEqual(schemaOf("create_doc").projectId.type, ["string", "null"]);
assert.deepEqual(schemaOf("get_docs").projectId.type, ["string", "null"]);
assert.deepEqual(schemaOf("get_activity").sinceISO.type, ["string", "null"]);
console.log("ai nullable: ok");
