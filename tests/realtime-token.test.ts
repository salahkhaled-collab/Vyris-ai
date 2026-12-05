// Realtime pass (ADR 0003 increment 3): genuine, unexpired, for one doc only.
import assert from "node:assert/strict";
import { signRealtimeToken, verifyRealtimeToken, REALTIME_TOKEN_TTL_S } from "@/lib/realtime-token";

const secret = "s".repeat(40);
const now = Date.parse("2026-12-05T12:00:00Z");
const t = signRealtimeToken({ u: "user1", n: "Sara", d: "doc1" }, secret, now);

assert.deepEqual(verifyRealtimeToken(t, "doc1", secret, now)?.u, "user1");
assert.equal(verifyRealtimeToken(t, "doc2", secret, now), null, "only for its own doc");
assert.equal(verifyRealtimeToken(t, "doc1", "x".repeat(40), now), null, "wrong secret");
assert.equal(verifyRealtimeToken(t, "doc1", secret, now + (REALTIME_TOKEN_TTL_S + 1) * 1000), null, "expired");
const [p, s] = t.split(".");
const forged = Buffer.from(JSON.stringify({ u: "admin", n: "x", d: "doc1", exp: 9e9 })).toString("base64url");
assert.equal(verifyRealtimeToken(`${forged}.${s}`, "doc1", secret, now), null, "edited payload fails");
assert.equal(verifyRealtimeToken(`${p}.`, "doc1", secret, now), null);
for (const bad of [null, 42, "", "a.b.c", "nodot"]) assert.equal(verifyRealtimeToken(bad, "doc1", secret, now), null);
assert.throws(() => signRealtimeToken({ u: "a", n: "b", d: "c" }, "short"), /32/);

console.log("realtime-token: ok");
