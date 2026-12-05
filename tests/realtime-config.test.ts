// Live co-editing settings (ADR 0003 increment 3): configured only with both
// settings and a long secret; colours are stable per user.
import assert from "node:assert/strict";
import { PRESENCE_COLORS, presenceColor, realtimeConfig } from "@/lib/realtime-config";

const secret = "s".repeat(32);
assert.deepEqual(realtimeConfig({ REALTIME_SECRET: secret, NEXT_PUBLIC_REALTIME_URL: "ws://localhost:1234" }), { url: "ws://localhost:1234", secret });
assert.ok(realtimeConfig({ REALTIME_SECRET: secret, NEXT_PUBLIC_REALTIME_URL: " wss://rt.example.com " }));
assert.equal(realtimeConfig({}), null);
assert.equal(realtimeConfig({ REALTIME_SECRET: secret }), null, "no url");
assert.equal(realtimeConfig({ REALTIME_SECRET: "short", NEXT_PUBLIC_REALTIME_URL: "ws://x" }), null, "short secret");
assert.equal(realtimeConfig({ REALTIME_SECRET: secret, NEXT_PUBLIC_REALTIME_URL: "https://x" }), null, "not a websocket url");

assert.equal(presenceColor("user1"), presenceColor("user1"));
for (const id of ["", "a", "user1", "cm0000000000000000000000", "ابجد"]) assert.ok(PRESENCE_COLORS.includes(presenceColor(id) as never));
assert.ok(new Set(["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8"].map(presenceColor)).size > 1, "not all one colour");

console.log("realtime-config: ok");
