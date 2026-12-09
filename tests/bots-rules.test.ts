import assert from "node:assert/strict";
import {
  DEFAULT_SCHEDULES,
  RULE_BOTS,
  addDays,
  inboxReport,
  isRuleBot,
  meetingReport,
  plannerReport,
  promiseReport,
  weeklyReport,
} from "@/lib/bots-rules";
import { BOT_TEMPLATES } from "@/lib/bots";
import { validateSchedule } from "@/lib/bot-schedule";

const now = new Date("2026-12-09T10:00:00Z");
const tz = "Africa/Cairo";

for (const t of BOT_TEMPLATES) assert.ok(isRuleBot(t.id), `${t.id} runs on rules`);
assert.equal(isRuleBot(null), false);
assert.equal(isRuleBot("custom"), false);
for (const id of RULE_BOTS) {
  const s = DEFAULT_SCHEDULES[id];
  assert.ok(validateSchedule({ ...s, task: "x" }).ok, `${id} default schedule is valid`);
}

assert.equal(addDays("2026-12-30", 3), "2027-01-02");

const promises = promiseReport(
  [
    { text: "send the proposal", counterpart: "Omar", direction: "MINE", dueDate: new Date("2026-12-07T10:00:00Z") },
    { text: "the budget", counterpart: "Lina", direction: "THEIRS", dueDate: new Date("2026-12-08T10:00:00Z") },
    { text: "logo files", counterpart: "Omar", direction: "MINE", dueDate: new Date("2026-12-09T12:00:00Z") },
    { text: "invoice", counterpart: null, direction: "MINE", dueDate: new Date("2026-12-12T10:00:00Z") },
    { text: "far away", counterpart: null, direction: "MINE", dueDate: new Date("2027-02-01T10:00:00Z") },
    { text: "no date", counterpart: null, direction: "MINE", dueDate: null },
  ],
  now,
  tz
);
assert.equal(promises.empty, false);
assert.match(promises.reply, /Late: you promised[\s\S]*send the proposal \(to Omar, due 2026-12-07\)/);
assert.match(promises.reply, /Late: waiting on them[\s\S]*Lina: the budget[\s\S]*Hi Lina, just checking on the budget/);
assert.match(promises.reply, /Due today[\s\S]*logo files/);
assert.match(promises.reply, /Due in the next 7 days[\s\S]*invoice \(to someone/);
assert.ok(!promises.reply.includes("far away") && !promises.reply.includes("no date"));
assert.equal(promiseReport([], now, tz).empty, true);

assert.equal(inboxReport({ status: "not_connected", list: null }).empty, true);
assert.equal(inboxReport({ status: "failed", list: null }).empty, true);
assert.equal(inboxReport({ status: "ok", list: [] }).empty, true);
const inbox = inboxReport({
  status: "ok",
  list: [
    { threadId: "a", from: "Sara", subject: "Draft?", daysWaiting: 2 },
    { threadId: "b", from: "Ali", subject: "", daysWaiting: 5 },
  ],
});
assert.equal(inbox.empty, false);
assert.ok(inbox.reply.indexOf("Ali") < inbox.reply.indexOf("Sara"), "oldest first");
assert.match(inbox.reply, /2 emails waiting[\s\S]*Ali: \(no subject\) \(5 days\)/);

const weekly = weeklyReport([
  { title: "Launch", done: ["Brief"], inProgress: ["Design"], blocked: [], overdue: [{ title: "Copy", day: "2026-12-01" }], dueNext: [] },
  { title: "Quiet", done: [], inProgress: [], blocked: [], overdue: [], dueNext: [] },
]);
assert.match(weekly.reply, /\*\*Launch\*\*\n- Done this week: Brief\n- In progress: Design\n- Late: Copy \(2026-12-01\)/);
assert.ok(!weekly.reply.includes("Quiet"));
assert.equal(weeklyReport([]).empty, true);

assert.equal(meetingReport({ meetings: null, openTasks: {}, promises: [] }, tz).empty, true);
assert.equal(meetingReport({ meetings: [], openTasks: {}, promises: [] }, tz).reply, "No meetings today.");
const meeting = meetingReport(
  {
    meetings: [{ title: "Acme weekly", start: "2026-12-09T12:00:00Z", allDay: false, attendees: ["omar@acme.com"], project: "Acme site", kind: "meeting" } as never],
    openTasks: { "Acme site": ["Homepage copy", "Hero image"] },
    promises: [{ text: "the sitemap", counterpart: "Omar", direction: "THEIRS", dueDate: null }],
  },
  tz
);
assert.match(meeting.reply, /\*\*14:00 Acme weekly\*\*/);
assert.match(meeting.reply, /Project: Acme site, open: Homepage copy; Hero image/);
assert.match(meeting.reply, /They promised: the sitemap/);
assert.match(meeting.reply, /Ask: Where are we on the sitemap\? \/ Anything blocking Homepage copy\?/);

const plan = plannerReport(
  [
    { id: "p1", title: "New client", totalTasks: 0, undatedOpen: 0, createdAt: new Date("2026-12-05T00:00:00Z") },
    { id: "p2", title: "Old empty", totalTasks: 0, undatedOpen: 0, createdAt: new Date("2026-10-01T00:00:00Z") },
    { id: "p3", title: "Messy", totalTasks: 9, undatedOpen: 4, createdAt: new Date("2026-10-01T00:00:00Z") },
  ],
  now,
  tz
);
assert.equal(plan.proposals.length, 1);
assert.equal(plan.proposals[0].input.projectId, "p1");
const tasks = plan.proposals[0].input.tasks as { title: string; dueDateISO: string }[];
assert.equal(tasks.length, 5);
assert.deepEqual(tasks[0], { title: "Kickoff call with the client", dueDateISO: "2026-12-10" });
assert.equal(tasks[4].dueDateISO, "2026-12-23");
assert.match(plan.reply, /Messy: 4 tasks/);
assert.ok(!plan.reply.includes("Old empty"));
assert.equal(plannerReport([], now, tz).empty, true);

const ny = promiseReport([{ text: "call", counterpart: "Sam", direction: "MINE", dueDate: new Date("2026-12-09T00:00:00Z") }], new Date("2026-12-09T15:00:00Z"), "America/New_York");
assert.match(ny.reply, /Due today/);
assert.ok(!ny.reply.includes("Late"));

console.log("bots-rules ok");
