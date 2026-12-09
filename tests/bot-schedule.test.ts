// Scheduled Vyris Bots: input checks and when a run is due (in the owner's time zone).
import assert from "node:assert/strict";
import { describeSchedule, isBotRunDue, localWeekday, scheduleOf, validateSchedule } from "@/lib/bot-schedule";

assert.deepEqual(validateSchedule(null), { ok: true, value: null });
assert.equal(validateSchedule({ kind: "HOURLY", hour: 9, task: "x" }).ok, false);
assert.equal(validateSchedule({ kind: "DAILY", hour: 24, task: "x" }).ok, false);
assert.equal(validateSchedule({ kind: "WEEKLY", hour: 9, day: 7, task: "x" }).ok, false);
assert.equal(validateSchedule({ kind: "DAILY", hour: 9, task: "  " }).ok, false);
assert.equal(validateSchedule({ kind: "DAILY", hour: 9, task: "x".repeat(501) }).ok, false);
const daily = validateSchedule({ kind: "DAILY", hour: 9, day: 3, task: " Brief me " });
assert.ok(daily.ok && daily.value?.day === null && daily.value.task === "Brief me", "daily ignores the day");

const D = { kind: "DAILY" as const, hour: 9, day: null, task: "t" };
const W = { kind: "WEEKLY" as const, hour: 16, day: 5, task: "t" }; // Friday 16:00
const cairo = "Africa/Cairo"; // UTC+2 in December
// 2026-12-09 is a Wednesday.
assert.equal(isBotRunDue(D, new Date("2026-12-09T06:30:00Z"), cairo, null), false, "08:30 Cairo: before 9");
assert.equal(isBotRunDue(D, new Date("2026-12-09T07:00:00Z"), cairo, null), true, "09:00 Cairo");
assert.equal(isBotRunDue(D, new Date("2026-12-09T13:00:00Z"), cairo, null), true, "missed run catches up later the same day");
assert.equal(isBotRunDue(D, new Date("2026-12-09T13:00:00Z"), cairo, new Date("2026-12-09T07:05:00Z")), false, "already ran today");
assert.equal(isBotRunDue(D, new Date("2026-12-10T07:00:00Z"), cairo, new Date("2026-12-09T07:05:00Z")), true, "next day");
// Day boundary in the owner's zone, not UTC: 23:30 UTC on the 9th is already the 10th in Cairo.
assert.equal(isBotRunDue({ ...D, hour: 1 }, new Date("2026-12-09T23:30:00Z"), cairo, new Date("2026-12-09T07:05:00Z")), true);
assert.equal(localWeekday(new Date("2026-12-11T14:00:00Z"), cairo), 5);
assert.equal(isBotRunDue(W, new Date("2026-12-11T14:00:00Z"), cairo, null), true, "Friday 16:00 Cairo");
assert.equal(isBotRunDue(W, new Date("2026-12-10T14:00:00Z"), cairo, null), false, "Thursday");
assert.equal(isBotRunDue(null, new Date(), cairo, null), false);

assert.equal(describeSchedule(W), "Every Friday at 16:00");
assert.equal(describeSchedule(D), "Every day at 09:00");
assert.equal(scheduleOf({ scheduleKind: "DAILY", scheduleHour: null, scheduleDay: null, scheduleTask: "x" }), null);

console.log("bot-schedule: ok");

// Review fixes: clean-up keeps runs whose proposals still wait for a decision.
import { hasOpenProposals } from "@/lib/bots-runner";
assert.equal(hasOpenProposals([{ id: "a" }, { id: "b" }], { a: "done" }), true);
assert.equal(hasOpenProposals([{ id: "a" }], { a: "dismissed" }), false);
assert.equal(hasOpenProposals([], {}), false);
assert.equal(hasOpenProposals(null, null), false);
console.log("bot-schedule review fixes: ok");
