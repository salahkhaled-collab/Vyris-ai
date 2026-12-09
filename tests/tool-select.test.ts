// Sending the model only the tools a request needs (smaller requests, fewer "busy" errors).
import assert from "node:assert/strict";
import { ALL_GROUPED_TOOLS, pickTools, selectToolNames } from "@/lib/ai/tool-select";
import { VYRIS_TOOLS } from "@/lib/ai/tools";

// Every tool is reachable through a group (a new tool must be added to one).
const all = VYRIS_TOOLS.map((t) => t.name as string);
for (const n of all) assert.ok(ALL_GROUPED_TOOLS.includes(n), `${n} is in a tool group`);

// Nothing recognisable: every tool, as before.
assert.equal(selectToolNames(["hmm"], null), null);
assert.equal(pickTools(VYRIS_TOOLS, null).length, VYRIS_TOOLS.length);

// A promise question gets the promise tools, not strategy or boards.
const p = selectToolNames(["What promises do I owe clients this week?"], null)!;
assert.ok(p.has("get_commitments") && p.has("track_commitment") && p.has("search_contacts"));
assert.ok(!p.has("create_objective") && !p.has("add_board_stickies"));
assert.ok(p.size < all.length / 2, `small set (${p.size})`);

// The page pulls in its tools; "go ahead" keeps the earlier request's tools.
assert.ok(selectToolNames(["ok"], "strategy")!.has("get_objectives"));
const followUp = selectToolNames(["Go ahead.", "Add a comment on the Launch notes doc"], null)!;
assert.ok(followUp.has("add_comment"));

// Broad questions get the overview tools.
const broad = selectToolNames(["What should I focus on today?"], "dashboard")!;
for (const n of ["get_attention", "get_commitments", "get_upcoming_meetings", "get_decisions", "get_risks", "get_recent_emails"]) assert.ok(broad.has(n), n);

// Arabic requests match too.
assert.ok(selectToolNames(["ما هي اجتماعات بكرة؟"], null)!.has("get_upcoming_meetings"));

// Order of the full list is kept.
const picked = pickTools(VYRIS_TOOLS, p).map((t) => t.name as string);
assert.deepEqual(picked, all.filter((n) => p.has(n)));

// Size check: roughly how many schema characters a typical request saves.
const size = (names: string[]) => JSON.stringify(VYRIS_TOOLS.filter((t) => names.includes(t.name))).length;
const saved = 1 - size([...p]) / size(all);
assert.ok(saved > 0.5, `saves over half the tool text (${Math.round(saved * 100)}%)`);
console.log(`tool-select: ok (promise request sends ${p.size}/${all.length} tools, ${Math.round(saved * 100)}% less tool text)`);
