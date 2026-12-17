import assert from "node:assert/strict";
import { myOpenTasks, dueLabel, type MyTask } from "@/lib/overview";
import { parseLayout, isValidLayout, DEFAULT_ORDER } from "@/lib/dashboard-layout";
import { toggleGroup, isGroupOpen } from "@/lib/navigation";

const t = (id: string, status: MyTask["status"], dueDate: string | null): MyTask => ({ id, title: id, status, dueDate, project: null });
const list = [t("a", "TODO", null), t("b", "DONE", "2026-12-01"), t("c", "TODO", "2026-12-09"), t("d", "BLOCKED", "2026-12-20"), t("e", "IN_PROGRESS", "2026-12-06")];
assert.deepEqual(myOpenTasks(list, 10).map((x) => x.id), ["d", "e", "c", "a"], "blocked first, then soonest, done hidden");
assert.equal(myOpenTasks(list, 2).length, 2);

const now = new Date(2026, 11, 5, 23, 0);
assert.deepEqual(dueLabel(new Date(2026, 11, 5, 1, 0).toISOString(), now), { text: "Today", overdue: false });
assert.deepEqual(dueLabel(new Date(2026, 11, 6, 9, 0).toISOString(), now), { text: "Tomorrow", overdue: false });
assert.deepEqual(dueLabel(new Date(2026, 11, 2, 9, 0).toISOString(), now), { text: "3 days late", overdue: true });
assert.equal(dueLabel(null, now), null);

const old = ["projects", "risks", "hide:bets", "objectives", "decisions"];
assert.equal(isValidLayout(old), true);
const p = parseLayout(old);
assert.deepEqual(p.order, ["projects", "risks", "objectives", "decisions", "mytasks", "activity"], "saved order kept, missing tiles appended");
assert.deepEqual(p.hidden, ["bets"], "a tile the user hid stays hidden");
assert.deepEqual(parseLayout(["mytasks", "projects", "activity"]).order, ["mytasks", "projects", "activity", "objectives", "decisions", "risks", "bets"], "layouts saved while tiles were hidden get them back");
assert.deepEqual(DEFAULT_ORDER, ["mytasks", "projects", "objectives", "decisions", "risks", "bets", "activity"]);
assert.equal(isValidLayout(["objectives", "hide:risks"]), true, "old saved layouts still validate");
assert.equal(DEFAULT_ORDER[0], "mytasks", "new users see their tasks first");

let closed: string[] = [];
closed = toggleGroup(closed, "Advisory");
assert.deepEqual(closed, ["Advisory"]);
assert.equal(isGroupOpen(closed, { label: "Advisory", items: [{ href: "/risks" }] }, "/dashboard"), false);
assert.equal(isGroupOpen(closed, { label: "Advisory", items: [{ href: "/risks" }] }, "/risks"), true);
assert.deepEqual(toggleGroup(closed, "Advisory"), []);

console.log("overview: ok");
