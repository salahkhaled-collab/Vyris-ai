// Docs editor helpers (ADR 0003, increment 2): relative time, list query, autosave.
import assert from "node:assert/strict";
import { timeAgo, docsQuery, docTitle, saveLabel, createAutosave, type Pending, type SaveState } from "@/lib/doc-editor";

const now = Date.parse("2026-12-05T12:00:00Z");
const ago = (sec: number) => new Date(now - sec * 1000).toISOString();
assert.equal(timeAgo(ago(10), now), "just now");
assert.equal(timeAgo(ago(5 * 60), now), "5m ago");
assert.equal(timeAgo(ago(3 * 3600), now), "3h ago");
assert.equal(timeAgo(ago(2 * 86400), now), "2d ago");
assert.equal(timeAgo(ago(-30), now), "just now", "clock skew is not 'in the future'");

assert.equal(docsQuery(), "/api/docs");
assert.equal(docsQuery("p 1", "  plan "), "/api/docs?projectId=p+1&q=plan");
assert.equal(docTitle({ title: " ", kind: "NOTE" }), "Untitled note");
assert.equal(saveLabel("error"), "Couldn't save");

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // Debounce: three quick edits, one request with the newest content and the loaded base.
  const sent: { c: Pending; base: string }[] = [];
  const states: SaveState[] = [];
  let reply: string | "conflict" = "t2";
  const a = createAutosave({
    delay: 20,
    base: "t1",
    onState: (s) => states.push(s),
    send: async (c, base) => {
      sent.push({ c, base });
      if (reply === "boom") throw new Error("network");
      return reply;
    },
  });
  a.change({ content: 1 });
  a.change({ content: 2 });
  a.change({ title: "Hi" });
  await tick(50);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { c: { content: 2, title: "Hi" }, base: "t1" });
  assert.equal(a.base, "t2", "next save uses the server's new updatedAt");
  assert.deepEqual(states, ["saving", "saved"]);

  // Conflict: nothing more is sent until resolved; "Keep mine" re-sends on the new base.
  reply = "conflict";
  a.change({ content: 3 });
  await a.flush();
  assert.equal(states.at(-1), "conflict");
  a.change({ content: 4 });
  await tick(40);
  assert.equal(sent.length, 2, "blocked after a conflict");
  reply = "t9";
  await a.resolve("t8", { title: "Hi", content: 4 });
  assert.deepEqual(sent.at(-1), { c: { title: "Hi", content: 4 }, base: "t8" });
  assert.equal(states.at(-1), "saved");

  // Error: changes are kept and go out with the next save.
  reply = "boom";
  a.change({ content: 5 });
  await a.flush();
  assert.equal(states.at(-1), "error");
  assert.ok(a.hasPending());
  const before = sent.length;
  await tick(60);
  assert.equal(sent.length, before, "no automatic retry after an error (a too-large doc must not be re-sent forever)");
  reply = "t10";
  await a.flush();
  assert.deepEqual(sent.at(-1)!.c, { content: 5 });
  assert.equal(states.at(-1), "saved");

  // "Load their version": local changes dropped.
  a.change({ content: 6 });
  a.resolve("t11");
  assert.equal(a.hasPending(), false);
  a.cancel();
  console.log("doc-editor: ok");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
