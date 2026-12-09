import assert from "node:assert/strict";
import { textToDoc, docText } from "@/lib/docs";
import { isWriteTool, normalizeActionInput, summarizeAction, MAX_FIELD_CHARS } from "@/lib/ai/actions";
import { VYRIS_TOOLS } from "@/lib/ai/tools";

const d = textToDoc("# Summary\n\nWe shipped boards.\n- Stickies\n- Templates\n\n## Next\r\nAI tools");
const types = d.content.map((n) => (n as { type: string }).type);
assert.deepEqual(types, ["heading", "paragraph", "bulletList", "heading", "paragraph"]);
assert.equal((d.content[2] as { content: unknown[] }).content.length, 2);
assert.equal((d.content[3] as { attrs: { level: number } }).attrs.level, 2);
assert.ok(docText(d).includes("Templates") && docText(d).includes("AI tools"));
assert.deepEqual(textToDoc("   ").content, [{ type: "paragraph" }]);

const names = VYRIS_TOOLS.map((t) => t.name as string);
for (const n of ["get_docs", "read_doc", "get_activity", "add_comment", "create_doc"]) assert.ok(names.includes(n), n);
assert.equal(isWriteTool("add_comment"), true);
assert.equal(isWriteTool("create_doc"), true);
assert.equal(isWriteTool("read_doc"), false);
assert.equal(isWriteTool("get_activity"), false);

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

assert.equal(summarizeAction("add_comment", { targetKind: "TASK" }, { task: "Write brief" }), 'Comment on task "Write brief"');
assert.equal(summarizeAction("add_comment", { targetKind: "DOC" }, { doc: "Notes" }), 'Comment on doc "Notes"');
assert.equal(summarizeAction("create_doc", { title: "Weekly summary" }), 'Create doc "Weekly summary", private');
assert.equal(summarizeAction("create_doc", { title: "Plan" }, { project: "Launch" }), 'Create doc "Plan", shared with "Launch"');

console.log("ai-workspace: ok");

assert.equal(normalizeActionInput("create_doc", { title: "x", body: { huge: "y".repeat(50_000) } }).ok, false);
console.log("ai-workspace review fixes: ok");

import { canRetryAfter } from "@/lib/ai/assistant";
assert.equal(canRetryAfter(24_000, 38_000), true);
assert.equal(canRetryAfter(24_000, 30_000), false);
assert.equal(canRetryAfter(45_000, 120_000), false);
console.log("ai retry: ok");

const schemaOf = (n: string) => (VYRIS_TOOLS.find((t) => t.name === n)!.input_schema as { properties: Record<string, { type: unknown }> }).properties;
assert.deepEqual(schemaOf("create_doc").projectId.type, ["string", "null"]);
assert.deepEqual(schemaOf("get_docs").projectId.type, ["string", "null"]);
assert.deepEqual(schemaOf("get_activity").sinceISO.type, ["string", "null"]);
console.log("ai nullable: ok");
