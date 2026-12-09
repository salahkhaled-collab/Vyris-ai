import assert from "node:assert/strict";
import { completeWithPythonLlm, shortRetryDelayMs } from "@/lib/ai/python-client";

const groq = 'Rate limit reached ... Please try again in 224.999999ms. Need more tokens?';
assert.equal(shortRetryDelayMs(null, groq), 325);
assert.equal(shortRetryDelayMs(null, "Please try again in 1.5s."), 1600);
assert.equal(shortRetryDelayMs("2", groq), 2100);
assert.equal(shortRetryDelayMs(null, "Please try again in 1m2s."), null);
assert.equal(shortRetryDelayMs("30", ""), null);
assert.equal(shortRetryDelayMs(null, "no hint"), null);
assert.equal(shortRetryDelayMs("", "try again in 2s"), 2100);

(async () => {
process.env.PYTHON_LLM_URL = "http://llm.test/v1/chat/completions";
const realFetch = globalThis.fetch;
let calls = 0;
globalThis.fetch = (async () => {
  calls++;
  if (calls === 1) return new Response(JSON.stringify({ error: { message: groq } }), { status: 429 });
  return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
}) as typeof fetch;
const out = await completeWithPythonLlm({ messages: [{ role: "user", content: "hi" }] });
assert.equal(out.text, "ok");
assert.equal(calls, 2);

calls = 0;
globalThis.fetch = (async () => {
  calls++;
  return new Response("Please try again in 20s", { status: 429 });
}) as typeof fetch;
await assert.rejects(completeWithPythonLlm({ messages: [{ role: "user", content: "hi" }] }), /status 429/);
assert.equal(calls, 1);

calls = 0;
globalThis.fetch = (async () => { calls++; return new Response("boom", { status: 500 }); }) as typeof fetch;
await assert.rejects(completeWithPythonLlm({ messages: [{ role: "user", content: "hi" }] }), /status 500/);
assert.equal(calls, 1);

globalThis.fetch = realFetch;
console.log("llm-retry ok");
})().catch((e) => { console.error(e); process.exit(1); });

import("@/lib/inbox-ai").then(({ rateLimitWait }) => {
  assert.equal(rateLimitWait(new Error("status 429: try again in 224.99ms")), 1);
  assert.equal(rateLimitWait(new Error("status 429: try again in 7.5s")), 8);
  assert.equal(rateLimitWait(new Error("status 429: try again in 1m2s")), 62);
  assert.equal(rateLimitWait(new Error("status 429: slow down")), 20);
  assert.equal(rateLimitWait(new Error("status 500")), null);
});
