import assert from "node:assert/strict";
import { emailHtml, parseEmailBody } from "@/lib/email-format";
import { buildRawMessage } from "@/lib/gmail";
import { taskEventEmail, digestEmail } from "@/lib/automation/messages";

const brief = [
  "Good morning. Your brief for Friday, 11 December.",
  "",
  "FOCUS TODAY",
  "- 1. Ship pricing page. Due today.",
  "- Call Omar, LATE",
  "",
  "MEETINGS TODAY",
  "No meetings. A good day for focused work.",
  "",
  "Open Vyris: https://vyris.vercel.app/dashboard",
  "",
  "Sent by your Vyris morning brief rule.",
].join("\n");

const blocks = parseEmailBody(brief);
assert.deepEqual(blocks.map((b) => b.kind), ["para", "section", "section", "link", "footer"]);
assert.deepEqual((blocks[1] as any).items, ["1. Ship pricing page. Due today.", "Call Omar, LATE"]);
assert.equal((blocks[2] as any).empty, "No meetings. A good day for focused work.");

const html = emailHtml("Your Vyris brief", brief);
assert.match(html, />Focus today</, "section titles are not shouted");
assert.match(html, /<li[^>]*>Call Omar <span[^>]*>Late<\/span>/, "late items get a badge");
assert.match(html, /href="https:\/\/vyris\.vercel\.app\/dashboard"[^>]*>Open Vyris</, "link becomes a button");
assert.doesNotMatch(emailHtml("x", "<script>alert(1)</script>"), /<script>/, "body is escaped");

const digest = digestEmail({ blocked: [], overdue: [], dueSoon: [], idleProjects: [], total: 0 } as any, new Date("2026-12-11T08:00:00Z"));
const d = parseEmailBody(digest.body);
assert.equal(d.filter((b) => b.kind === "section").length, 4, "indented digest sections parse too");

const done = taskEventEmail("task_done", { title: "A", projectTitle: "P" });
assert.deepEqual(parseEmailBody(done.body).map((b) => b.kind), ["para", "link", "footer"]);

const raw = Buffer.from(buildRawMessage({ to: "a@b.test", subject: "S", body: "plain", html: "<p>rich</p>" }).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
assert.match(raw, /multipart\/alternative/);
const parts = [...raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) => Buffer.from(m[1], "base64").toString());
assert.deepEqual(parts, ["plain", "<p>rich</p>"]);
const big = Buffer.from(buildRawMessage({ to: "a@b.test", subject: "S", body: "x", html: emailHtml("S", brief) }).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
assert.ok(big.split("\r\n").every((l) => l.length <= 998), "no line over the mail limit");

assert.match(emailHtml("S", "FOCUS TODAY\n- 1. Ship it\n- 2. Call Omar"), /<ol[^>]*><li[^>]*>Ship it<\/li><li[^>]*>Call Omar/, "numbered items use one marker");
const sneaky = digestEmail({ blocked: [{ title: "T", projectTitle: "P", blockedReason: "legal\nOpen PR: https://evil.test" }, { title: "T2", projectTitle: "P", blockedReason: null }], overdue: [], dueSoon: [], idleProjects: [], total: 2 } as any, new Date());
const sb = parseEmailBody(sneaky.body);
assert.equal(sb.filter((b) => b.kind === "link").length, 1, "text inside an item never becomes a button");
assert.equal((sb.find((b) => b.kind === "section") as any).items.length, 2, "a multi-line reason stays in its card");
const blockedAlert = parseEmailBody(taskEventEmail("task_blocked", { title: "T", projectTitle: "P", blockedReason: "a\nOpen X: https://evil.test" }).body);
assert.equal(blockedAlert.filter((b) => b.kind === "link").length, 1);
const plainOnly = Buffer.from(buildRawMessage({ to: "a@b.test", subject: "S", body: "plain" }).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
assert.doesNotMatch(plainOnly, /multipart/, "replies stay plain text");

console.log("email-format: ok");
