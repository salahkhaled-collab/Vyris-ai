import assert from "node:assert/strict";
import { parseChatText, parseInline, safeHref } from "@/lib/chat-format";

assert.deepEqual(parseInline("a **b** c"), [
  { t: "text", v: "a " },
  { t: "b", v: "b" },
  { t: "text", v: " c" },
]);
assert.deepEqual(parseInline("use `x*y` and *soft* or _also_"), [
  { t: "text", v: "use " },
  { t: "code", v: "x*y" },
  { t: "text", v: " and " },
  { t: "i", v: "soft" },
  { t: "text", v: " or " },
  { t: "i", v: "also" },
]);
assert.deepEqual(parseInline("2 * 3 * 4 and snake_case_name"), [{ t: "text", v: "2 * 3 * 4 and snake_case_name" }]);
assert.deepEqual(parseInline("[Open](/projects/1) or [site](https://x.com)"), [
  { t: "link", v: "Open", href: "/projects/1" },
  { t: "text", v: " or " },
  { t: "link", v: "site", href: "https://x.com" },
]);
assert.equal(safeHref("javascript:alert(1)"), null);
assert.equal(safeHref("//evil.com"), null);
assert.equal(safeHref("/tasks"), "/tasks");
const links = parseInline("[bad](javascript:alert(1))");
assert.ok(links.every((x) => x.t !== "link"), "unsafe link is plain text");

const blocks = parseChatText(
  [
    "You have **3** late promises.",
    "",
    "### Late",
    "- **Omar**: proposal",
    "* Lina: budget",
    "  Follow-up: ask today",
    "",
    "1. Call Omar",
    "2. Email Lina",
    "---",
    "| Client | Due |",
    "|---|---|",
    "| Acme | Thu |",
    "Line one",
    "line two",
  ].join("\n")
);
assert.deepEqual(blocks.map((b) => b.k), ["p", "h", "ul", "ol", "table", "p"]);
const ul = blocks[2] as Extract<(typeof blocks)[number], { k: "ul" }>;
assert.equal(ul.items.length, 2);
assert.equal(ul.items[1].map((x) => (x.t === "br" ? "|" : x.v)).join(""), "Lina: budget|Follow-up: ask today");
const ol = blocks[3] as Extract<(typeof blocks)[number], { k: "ol" }>;
assert.equal(ol.start, 1);
assert.equal(ol.items.length, 2);
const table = blocks[4] as Extract<(typeof blocks)[number], { k: "table" }>;
assert.equal(table.head.length, 2);
assert.equal(table.rows.length, 1);
assert.equal(table.rows[0][0][0].v, "Acme");
const last = blocks[5] as Extract<(typeof blocks)[number], { k: "p" }>;
assert.equal(last.lines.length, 2);

assert.deepEqual(parseChatText(""), []);
assert.equal(parseChatText("مرحبا **أحمد**")[0].k, "p");

console.log("chat-format ok");
