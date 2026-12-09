import assert from "node:assert/strict";
import { checkMoodleUrl, isPrivateIp, parseIcs, parseIcsDate, planSync, cleanTitle } from "@/lib/moodle";

const good = "https://moodle.uni.edu/calendar/export_execute.php?userid=5&authtoken=abc&preset_what=all&preset_time=recentupcoming";
assert.deepEqual(checkMoodleUrl(good), { url: good });
for (const bad of [
  "http://moodle.uni.edu/calendar/export_execute.php?authtoken=a",
  "https://moodle.uni.edu/login/index.php?authtoken=a",
  "https://moodle.uni.edu/calendar/export_execute.php?userid=5",
  "https://10.0.0.5/calendar/export_execute.php?authtoken=a",
  "https://[::1]/calendar/export_execute.php?authtoken=a",
  "https://u:p@moodle.uni.edu/calendar/export_execute.php?authtoken=a",
  "https://moodle.uni.edu:8443/calendar/export_execute.php?authtoken=a",
  "nope",
  42,
]) {
  assert.ok("error" in checkMoodleUrl(bad), `rejects ${bad}`);
}

for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
  assert.ok(isPrivateIp(ip), `${ip} is private`);
}
for (const ip of ["8.8.8.8", "172.32.0.1", "2001:4860::8888", "::ffff:8.8.8.8"]) assert.ok(!isPrivateIp(ip), `${ip} is public`);

assert.equal(parseIcsDate("20261210T235900Z", "")!.toISOString(), "2026-12-10T23:59:00.000Z");
assert.equal(parseIcsDate("20261210", "VALUE=DATE")!.toISOString(), "2026-12-10T23:59:00.000Z");
assert.equal(parseIcsDate("20261210T120000", "TZID=Africa/Cairo")!.toISOString(), "2026-12-10T10:00:00.000Z");
assert.equal(parseIcsDate("20260710T120000", "TZID=\"Europe/London\"")!.toISOString(), "2026-07-10T11:00:00.000Z");
assert.equal(parseIcsDate("bad", ""), null);

const ics = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:1@moodle.uni.edu",
  "SUMMARY:Lab report 3 is due",
  "DTSTART:20261212T215900Z",
  "CATEGORIES:CS101\\, Fall",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:2@moodle.uni.edu",
  "SUMMARY:Quiz 2 opens",
  "DTSTART:20261212T080000Z",
  "CATEGORIES:CS101\\, Fall",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:3@moodle.uni.edu",
  "SUMMARY:Very long essay title that wraps onto",
  "  the next line",
  "DTSTART;TZID=Africa/Cairo:20261214T235900",
  "CATEGORIES:HIST200",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:4@moodle.uni.edu",
  "SUMMARY:Dentist",
  "DTSTART:20261213T090000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:5@moodle.uni.edu",
  "SUMMARY:Old essay is due",
  "DTSTART:20261101T090000Z",
  "CATEGORIES:HIST200",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "SUMMARY:No uid",
  "DTSTART:20261213T090000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const events = parseIcs(ics);
assert.equal(events.length, 5, "event without UID is dropped");
assert.equal(events[0].category, "CS101, Fall");
assert.equal(events[2].summary, "Very long essay title that wraps onto the next line");
assert.equal(events[2].start.toISOString(), "2026-12-14T21:59:00.000Z");

const now = new Date("2026-12-09T12:00:00Z");
const plan = planSync(events, new Set(), now);
assert.deepEqual(
  plan.map((p) => p.title),
  ["Lab report 3", "Very long essay title that wraps onto the next line"],
  "skips opens, personal and old events"
);
assert.deepEqual(plan[0].course, { name: "CS101, Fall", code: "CS101, Fall" });
assert.equal(plan[0].externalId, "moodle:1@moodle.uni.edu");

const again = planSync(events, new Set(["moodle:5@moodle.uni.edu"]), now);
assert.ok(again.some((p) => p.title === "Old essay" && p.exists), "keeps updating events already brought in");

assert.equal(planSync([...events, events[0]], new Set(), now).length, 2, "duplicate UIDs count once");
assert.equal(cleanTitle("   "), "Moodle event");
assert.equal(planSync([{ ...events[0], category: "X".repeat(50) }], new Set(), now)[0].course!.code.length, 20);

console.log("moodle ok");
