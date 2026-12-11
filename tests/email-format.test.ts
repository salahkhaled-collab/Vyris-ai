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
assert.match(raw, /text\/plain[\s\S]*plain[\s\S]*text\/html[\s\S]*<p>rich<\/p>/);
const plainOnly = Buffer.from(buildRawMessage({ to: "a@b.test", subject: "S", body: "plain" }).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
assert.doesNotMatch(plainOnly, /multipart/, "replies stay plain text");

console.log("email-format: ok");
