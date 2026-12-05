// Activity feed (ADR 0003): sentences, links, day grouping, relative time, limit clamping.
import assert from "node:assert/strict";
import { eventSentence, eventHref, groupByDay, dayLabel, relativeTime, initials, feedLimit } from "@/lib/activity-format";

const sara = { id: "u1", name: "Sara Ali" };
const ev = (over: Record<string, unknown>) =>
  ({ verb: "completed", targetKind: "TASK", targetId: "t1", projectId: "p1", summary: "Write brief", actor: sara, ...over }) as never;

// Sentences in plain words.
assert.equal(eventSentence(ev({})), "Sara Ali completed 'Write brief'");
assert.equal(eventSentence(ev({ verb: "commented", targetKind: "COMMENT", summary: "Looks good" })), "Sara Ali commented: \"Looks good\"");
assert.equal(eventSentence(ev({ verb: "created", targetKind: "PROJECT", summary: "Launch" })), "Sara Ali created project 'Launch'");
assert.equal(eventSentence(ev({ verb: "uploaded", targetKind: "FILE", summary: "deck.pdf" })), "Sara Ali uploaded file 'deck.pdf'");
assert.equal(eventSentence(ev({ verb: "status", targetKind: "PROJECT", summary: "project 'Launch' to Paused" })), "Sara Ali updated project 'Launch' to Paused");
assert.equal(eventSentence(ev({ actor: null })), "Someone completed 'Write brief'");
assert.equal(eventSentence(ev({ actor: { id: "u2", name: "  " } })), "Someone completed 'Write brief'");

// Links.
assert.equal(eventHref(ev({})), "/tasks?task=t1");
assert.equal(eventHref(ev({ targetKind: "PROJECT", targetId: "p9" })), "/projects#project-p9");
assert.equal(eventHref(ev({ targetKind: "FILE" })), "/documents");
assert.equal(eventHref(ev({ targetKind: "COMMENT", targetId: "c1" })), "/projects#project-p1", "comment goes to its project");
assert.equal(eventHref(ev({ targetKind: "COMMENT", projectId: null })), null);
assert.equal(eventHref(ev({ verb: "deleted", targetKind: "PROJECT", projectId: null })), null, "a deleted project has nowhere to go");
assert.equal(eventHref(ev({ verb: "deleted", targetKind: "FILE" })), "/projects#project-p1");

// Day grouping (local time, events newest first).
const now = new Date(2026, 11, 5, 15, 0);
assert.equal(dayLabel(new Date(2026, 11, 5, 0, 1), now), "Today");
assert.equal(dayLabel(new Date(2026, 11, 4, 23, 59), now), "Yesterday");
assert.equal(dayLabel(new Date(2026, 0, 1, 12), new Date(2026, 0, 2, 9)), "Yesterday");
assert.match(dayLabel(new Date(2026, 11, 1, 9), now), /1 Dec 2026/);
const groups = groupByDay(
  [new Date(2026, 11, 5, 14), new Date(2026, 11, 5, 9), new Date(2026, 11, 4, 20), new Date(2026, 10, 30, 8)].map((d) => ({ createdAt: d.toISOString() })),
  now
);
assert.deepEqual(groups.map((g) => g.events.length), [2, 1, 1]);
assert.deepEqual(groups.slice(0, 2).map((g) => g.label), ["Today", "Yesterday"]);
assert.match(groups[2].label, /30 Nov 2026/);

// Relative time.
assert.equal(relativeTime(new Date(now.getTime() - 20_000), now), "just now");
assert.equal(relativeTime(new Date(now.getTime() - 5 * 60_000), now), "5m ago");
assert.equal(relativeTime(new Date(now.getTime() - 3 * 3600_000), now), "3h ago");
assert.equal(relativeTime(new Date(now.getTime() - 2 * 86400_000), now), "2d ago");
assert.equal(relativeTime(new Date(now.getTime() + 60_000), now), "just now", "clock skew never shows the future");

assert.equal(initials("Sara Ali"), "SA");
assert.equal(initials("omar"), "O");
assert.equal(initials(null), "?");

// limit: default 30, max 100, junk falls back.
assert.equal(feedLimit(null), 30);
assert.equal(feedLimit("5"), 5);
assert.equal(feedLimit("500"), 100);
for (const bad of ["0", "-3", "abc", ""]) assert.equal(feedLimit(bad), 30);

console.log("activity-feed: ok");
