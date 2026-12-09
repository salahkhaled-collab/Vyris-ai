// Whole-workspace search and "what's open" context for the assistant.
import assert from "node:assert/strict";
import { openItemFromPath } from "@/lib/ai/open-item";
import { selectToolNames, toolNamesForAreas, pickTools } from "@/lib/ai/tool-select";
import { VYRIS_TOOLS } from "@/lib/ai/tools";
import { isWriteTool } from "@/lib/ai/actions";

// Paths -> open item.
assert.deepEqual(openItemFromPath("/projects/cmx7tkkz2000p3fg09p8jjj9l/space"), { kind: "project", id: "cmx7tkkz2000p3fg09p8jjj9l" });
assert.deepEqual(openItemFromPath("/docs/cmxahv1ho0005krbe7mkmak8k"), { kind: "doc", id: "cmxahv1ho0005krbe7mkmak8k" });
assert.equal(openItemFromPath("/projects"), null);
assert.equal(openItemFromPath("/docs/x"), null, "too short to be an id");
assert.equal(openItemFromPath("/docs/abc'; drop table"), null);
assert.equal(openItemFromPath(null), null);

// search_workspace: a read tool, sent with normal requests, never to bots.
assert.ok(VYRIS_TOOLS.some((t) => t.name === "search_workspace"));
assert.equal(isWriteTool("search_workspace"), false);
assert.ok(selectToolNames(["Show me everything about Acme"], null)!.has("search_workspace"));
assert.ok(!toolNamesForAreas(["tasks"]).has("search_workspace"), "bots stay inside their areas");
assert.ok(pickTools(VYRIS_TOOLS, null).some((t) => t.name === "search_workspace"), "all-tools fallback includes it");

console.log("ai-search-context: ok");
