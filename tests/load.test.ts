import assert from "node:assert/strict";
import { getJson, confirmSignedOut } from "@/lib/load";

const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const offline = (async () => {
  throw new TypeError("network");
}) as unknown as typeof fetch;

(async () => {
  assert.deepEqual(await getJson("/x", undefined, reply(200, { projects: [] })), { projects: [] });
  await assert.rejects(getJson("/x", undefined, reply(500, { projects: [] })));
  await assert.rejects(getJson("/x", undefined, offline));

  assert.equal(await confirmSignedOut(reply(200, {})), true);
  assert.equal(await confirmSignedOut(reply(200, null)), true);
  assert.equal(await confirmSignedOut(reply(200, { user: { name: "A" } })), false);
  assert.equal(await confirmSignedOut(reply(500, {})), false);
  assert.equal(await confirmSignedOut(offline), false);
  console.log("load ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
