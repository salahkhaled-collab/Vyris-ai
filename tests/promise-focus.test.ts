// Brief focus: my promises due today/tomorrow, chasing their late promises.
import assert from "node:assert/strict";
import { pickFocus } from "@/lib/morning-brief";
const empty = { report: { overdue: [], blocked: [], dueSoon: [], idleProjects: [], total: 0 }, meetings: null, unanswered: null, changes: [], goals: [] };
const now = new Date("2026-11-15T05:25:00Z");
const run = (commitments: any[], at = now, timeZone = "Africa/Cairo") => pickFocus({ ...empty, commitments, now: at, timeZone } as any);
const mine = (text: string, dueDate: string | null, counterpart: string | null = "Omar") => ({ text, counterpart, owner: "me", dueDate, overdue: false });

let f = run([mine("Send quote", "2026-11-15"), mine("Call back", "2026-11-15", null)]);
assert.equal(f[0].title, "Promise due today: Send quote"); assert.equal(f[0].why, "For Omar"); assert.equal(f[0].kind, "promise");
assert.equal(f[1].why, "You promised this for today");

f = run([{ text: "Confirm budget", counterpart: "Sara", owner: "them", dueDate: "2026-11-10", overdue: true }, { text: "Send logo", counterpart: null, owner: "them", dueDate: null, overdue: true }]);
assert.equal(f[0].title, "Chase Sara: Confirm budget"); assert.equal(f[0].why, "They promised it by 2026-11-10");
assert.equal(f[1].title, "Chase them: Send logo"); assert.equal(f[1].why, "They promised this and it's late");

// tomorrow ranks last, after due-today tasks
const dueSoon = [{ taskId: "t", projectId: "p", title: "Pay rent", projectTitle: "Ops", dueDate: "2026-11-15T00:00:00.000Z" }];
f = pickFocus({ ...empty, report: { ...empty.report, dueSoon }, commitments: [mine("Send deck", "2026-11-16")], now, timeZone: "Africa/Cairo" } as any);
assert.deepEqual(f.map((x) => x.title), ['"Pay rent" is due today', "Due tomorrow: Send deck"]);
assert.equal(f[1].why, "For Omar");
assert.equal(run([mine("X", "2026-11-16", null)])[0].why, "You promised this for tomorrow");

// month rollover: tomorrow of Nov 30 is Dec 1
assert.equal(run([mine("Y", "2026-12-01")], new Date("2026-11-30T10:00:00Z"))[0].title, "Due tomorrow: Y");

assert.deepEqual(run([mine("Far", "2026-11-18")]), [], "3 days out is not shown");

// LA: 06:00Z on Dec 9 is still Dec 8 there
f = run([mine("LA", "2026-12-08")], new Date("2026-12-09T06:00:00Z"), "America/Los_Angeles");
assert.equal(f[0].title, "Promise due today: LA");

console.log("promise-focus: ok");
