import assert from "node:assert/strict";

let me: any = { id: "owner1", email: "owner@x.co", name: "Owner" };
let role = "OWNER";
const naPath = require.resolve("next-auth");
require.cache[naPath] = { id: naPath, filename: naPath, loaded: true, exports: { getServerSession: async () => (me ? { user: me } : null) } } as unknown as NodeModule;
(globalThis as any).__vyrisTestWorkspace = async () => ({ workspaceId: "wsA", name: "Acme", mode: "WORK", isTeam: true, teamId: "tA", role });

const { prisma } = require("@/lib/prisma");
const B = require("@/lib/billing");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

const KEYS = {
  PADDLE_API_KEY: "pdl_sdbx_apikey_test",
  NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "test_token",
  PADDLE_WEBHOOK_SECRET: "whsec_local_test",
  PADDLE_PRICE_PRO: "pri_pro",
  PADDLE_PRICE_TEAM: "pri_team",
};
const keysOn = () => Object.assign(process.env, KEYS);
const keysOff = () => { for (const k of Object.keys(KEYS)) delete process.env[k]; };

const explode = (name: string) => new Proxy({}, { get: () => () => { throw new Error(`${name} touched while billing is off`); } });

const subs = new Map<string, any>();
const events = new Set<string>();
const workspaces = new Set(["wsA", "wsB"]);
let proposalCount = 0;
let memberCount = 1;
let inviteCount = 0;
let accounts: { provider: string; scope: string | null }[] = [];

function installDb() {
  D("subscription", {
    findUnique: async ({ where }: any) => {
      if (where.workspaceId) return subs.get(where.workspaceId) ?? null;
      return [...subs.values()].find((s) => s.paddleSubscriptionId === where.paddleSubscriptionId) ?? null;
    },
    upsert: async ({ where, create, update }: any) => {
      const cur = subs.get(where.workspaceId);
      const next = cur ? { ...cur, ...update } : { status: null, plan: "FREE", cancelAtPeriodEnd: false, ...create };
      subs.set(where.workspaceId, next);
      return next;
    },
  });
  D("billingEvent", {
    findUnique: async ({ where }: any) => (events.has(where.id) ? { id: where.id } : null),
    create: async ({ data }: any) => {
      if (events.has(data.id)) throw Object.assign(new Error("dup"), { code: "P2002" });
      events.add(data.id);
      return data;
    },
  });
  D("workspace", { findUnique: async ({ where }: any) => (workspaces.has(where.id) ? { id: where.id } : null) });
  D("emailProposal", { count: async () => proposalCount });
  D("workspaceMember", { count: async () => memberCount });
  D("invite", { count: async () => inviteCount });
  D("account", { findMany: async () => accounts });
  D("$transaction", async (fn: any) => fn(prisma));
}

const results: string[] = [];
let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); }
}

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
const TS = Math.floor(NOW / 1000);

function subEvent(over: any = {}) {
  const { data, ...rest } = over;
  return {
    event_id: "evt_1",
    event_type: "subscription.created",
    occurred_at: "2026-12-17T12:00:00.000Z",
    notification_id: "ntf_1",
    ...rest,
    data: {
      id: "sub_1",
      status: "trialing",
      customer_id: "ctm_1",
      custom_data: { workspaceId: "wsA" },
      current_billing_period: { starts_at: "2026-12-17T12:00:00Z", ends_at: "2026-12-31T12:00:00Z" },
      scheduled_change: null,
      items: [{ price: { id: "pri_pro" }, trial_dates: { starts_at: "2026-12-17T12:00:00Z", ends_at: "2026-12-31T12:00:00Z" } }],
      ...data,
    },
  };
}

(async () => {
  console.error = () => {};

  await check("signature: valid header verifies", () => {
    const body = JSON.stringify(subEvent());
    const header = B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, TS);
    assert.match(header, /^ts=\d+;h1=[0-9a-f]{64}$/);
    assert.equal(B.verifyPaddleSignature(header, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), true);
  });

  await check("signature: tampered body, wrong secret, malformed header all fail", () => {
    const body = JSON.stringify(subEvent());
    const header = B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, TS);
    assert.equal(B.verifyPaddleSignature(header, body.replace("wsA", "wsB"), KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature(header, body, "other_secret", NOW), false);
    assert.equal(B.verifyPaddleSignature(header.replace(/h1=./, "h1=0"), body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature(`ts=${TS}`, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature("garbage", body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature(null, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature(header, body, "", NOW), false);
  });

  await check("signature: stale or future timestamp rejected, small skew accepted", () => {
    const body = "{}";
    const old = B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, TS - 301);
    const future = B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, TS + 301);
    const recent = B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, TS - 30);
    assert.equal(B.verifyPaddleSignature(old, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature(future, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), false);
    assert.equal(B.verifyPaddleSignature(recent, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), true);
  });

  await check("signature: any h1 may match during secret rotation", () => {
    const body = "{}";
    const good = B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, TS).split(";")[1];
    assert.equal(B.verifyPaddleSignature(`ts=${TS};h1=${"0".repeat(64)};${good}`, body, KEYS.PADDLE_WEBHOOK_SECRET, NOW), true);
  });

  await check("mapping: events to plan and status", () => {
    const env = KEYS as any;
    const trial = B.mapPaddleEvent(subEvent(), env);
    assert.equal(trial.workspaceId, "wsA");
    assert.equal(trial.subscriptionId, "sub_1");
    assert.equal(trial.customerId, "ctm_1");
    assert.deepEqual({ ...trial.state, trialEndsAt: trial.state.trialEndsAt.toISOString() }, {
      plan: "PRO", status: "trialing", trialEndsAt: "2026-12-31T12:00:00.000Z",
      currentPeriodEnd: trial.state.currentPeriodEnd, cancelAtPeriodEnd: false,
    });
    const team = B.mapPaddleEvent(subEvent({ event_type: "subscription.updated", data: { status: "active", items: [{ price: { id: "pri_team" } }] } }), env);
    assert.equal(team.state.plan, "TEAM");
    assert.equal(team.state.trialEndsAt, null);
    const leaving = B.mapPaddleEvent(subEvent({ event_type: "subscription.updated", data: { status: "active", scheduled_change: { action: "cancel", effective_at: "2026-12-31T12:00:00Z" } } }), env);
    assert.equal(leaving.state.cancelAtPeriodEnd, true);
    const canceled = B.mapPaddleEvent(subEvent({ event_type: "subscription.canceled", data: { status: "canceled" } }), env);
    assert.equal(B.effectivePlan(canceled.state), "FREE");
    const pastDue = B.mapPaddleEvent(subEvent({ event_type: "subscription.past_due", data: { status: "past_due" } }), env);
    assert.equal(B.effectivePlan(pastDue.state), "PRO", "keeps access while Paddle retries payment");
    assert.equal(B.effectivePlan({ plan: "PRO", status: "paused" }), "FREE");
    assert.equal(B.mapPaddleEvent(subEvent({ data: { items: [{ price: { id: "pri_other" } }] } }), env), null, "unknown price");
    assert.equal(B.mapPaddleEvent(subEvent({ event_type: "customer.updated" }), env), null, "unknown event");
    assert.equal(B.mapPaddleEvent({ event_type: "subscription.created", data: null }, env), null);
    const txn = B.mapPaddleEvent({ event_type: "transaction.completed", data: { subscription_id: "sub_1", customer_id: "ctm_1", custom_data: { workspaceId: "wsA" } } }, env);
    assert.deepEqual(txn, { workspaceId: "wsA", subscriptionId: "sub_1", customerId: "ctm_1", state: null });
    assert.equal(B.mapPaddleEvent({ event_type: "transaction.completed", data: { customer_id: "ctm_1" } }, env), null, "one-off transaction");
  });

  installDb();
  keysOn();

  await check("webhook apply: idempotent by event id", async () => {
    assert.equal(await B.applyPaddleEvent(subEvent()), "applied");
    assert.equal(subs.get("wsA").plan, "PRO");
    assert.equal(subs.get("wsA").status, "trialing");
    assert.equal(subs.get("wsA").paddleCustomerId, "ctm_1");
    assert.equal(await B.applyPaddleEvent(subEvent()), "duplicate");
    assert.equal(events.size, 1);
  });

  await check("webhook apply: out-of-order older event is ignored", async () => {
    assert.equal(await B.applyPaddleEvent(subEvent({ event_id: "evt_2", event_type: "subscription.updated", occurred_at: "2026-12-17T13:00:00.000Z", data: { status: "active" } })), "applied");
    assert.equal(await B.applyPaddleEvent(subEvent({ event_id: "evt_3", event_type: "subscription.updated", occurred_at: "2026-12-17T12:30:00.000Z", data: { status: "past_due" } })), "stale");
    assert.equal(subs.get("wsA").status, "active");
  });

  await check("webhook apply: later events map by subscription id; unknown workspace ignored", async () => {
    assert.equal(await B.applyPaddleEvent(subEvent({ event_id: "evt_4", event_type: "subscription.canceled", occurred_at: "2026-12-18T00:00:00.000Z", data: { status: "canceled", custom_data: null } })), "applied");
    assert.equal(B.effectivePlan(subs.get("wsA")), "FREE");
    assert.equal(await B.applyPaddleEvent(subEvent({ event_id: "evt_5", data: { id: "sub_x", custom_data: { workspaceId: "ws_missing" } } })), "ignored");
    assert.equal(await B.applyPaddleEvent({ event_id: "evt_6", event_type: "customer.updated", occurred_at: "2026-12-18T00:00:00.000Z", data: {} }), "ignored");
    assert.equal(await B.applyPaddleEvent({ event_type: "subscription.created" }), "ignored", "missing ids");
  });

  await check("webhook apply: a stale cancel of an old subscription never downgrades a newer one", async () => {
    assert.equal(await B.applyPaddleEvent(subEvent({ event_id: "evt_7", occurred_at: "2026-12-19T00:00:00.000Z", data: { id: "sub_2", status: "active", custom_data: { workspaceId: "wsA" } } })), "applied");
    assert.equal(await B.applyPaddleEvent(subEvent({ event_id: "evt_8", event_type: "subscription.canceled", occurred_at: "2026-12-20T00:00:00.000Z", data: { id: "sub_1", status: "canceled" } })), "ignored");
    assert.equal(B.effectivePlan(subs.get("wsA")), "PRO");
  });

  await check("webhook route: verifies, applies, rejects bad signatures", async () => {
    const { POST } = require("@/app/api/billing/webhook/route");
    const send = (body: string, sig: string | null) =>
      POST({ text: async () => body, headers: new Headers(sig ? { "paddle-signature": sig } : {}) } as any);
    const body = JSON.stringify(subEvent({ event_id: "evt_route", occurred_at: "2026-12-21T00:00:00.000Z", data: { id: "sub_b", custom_data: { workspaceId: "wsB" }, status: "active", items: [{ price: { id: "pri_team" } }] } }));
    const now = Math.floor(Date.now() / 1000);
    const ok = await send(body, B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, now));
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).result, "applied");
    assert.equal(subs.get("wsB").plan, "TEAM");
    assert.equal((await send(body, B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, now))).status, 200, "retry is fine");
    assert.equal((await send(body + " ", B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, now))).status, 401);
    assert.equal((await send(body, null)).status, 401);
    assert.equal((await send(body, B.signPaddlePayload(body, KEYS.PADDLE_WEBHOOK_SECRET, now - 3600))).status, 401);
  });

  await check("limits: enforced only when billing is enabled", async () => {
    subs.clear();
    proposalCount = 50; memberCount = 1; inviteCount = 0;
    accounts = [{ provider: "google", scope: "openid https://www.googleapis.com/auth/gmail.readonly" }];
    assert.equal(await B.proposalLimitReached("wsA"), true, "free: 50 per month");
    assert.equal(await B.seatLimitReached("wsA", "tA", true), true, "free: 1 seat");
    assert.equal(await B.inboxLimitReached("owner1", "wsA", "azure-ad"), true, "free: 1 inbox");
    proposalCount = 49;
    assert.equal(await B.proposalLimitReached("wsA"), false);
    subs.set("wsA", { workspaceId: "wsA", plan: "PRO", status: "active" });
    proposalCount = 5000;
    assert.equal(await B.proposalLimitReached("wsA"), false, "pro: unlimited");
    assert.equal(await B.inboxLimitReached("owner1", "wsA", "azure-ad"), false, "pro: 3 inboxes");
    assert.equal(await B.seatLimitReached("wsA", "tA", true), true, "pro: still 1 seat");
    subs.set("wsA", { workspaceId: "wsA", plan: "TEAM", status: "active" });
    memberCount = 3; inviteCount = 1;
    assert.equal(await B.seatLimitReached("wsA", "tA", true), false, "team: 4 of 5");
    inviteCount = 2;
    assert.equal(await B.seatLimitReached("wsA", "tA", true), true, "pending invites hold seats");
    assert.equal(await B.seatLimitReached("wsA", "tA", false), false, "accepting an invite uses its held seat");
    assert.equal(B.isMailAccount({ provider: "google", scope: "openid email" }, "azure-ad"), false, "Google sign-in alone is not an inbox");
  });

  await check("email scan: over the free limit, mail waits and nothing is lost", async () => {
    const { scanMailbox } = require("@/lib/email-tasks-server");
    subs.clear();
    proposalCount = 50;
    const saved: any[] = [];
    D("emailScanState", { findUnique: async () => null, upsert: async (a: any) => { saved.push(a); return a.create; } });
    D("emailScanItem", { findMany: async () => [] });
    let aiCalls = 0;
    const deps = {
      read: async () => ({ provider: "gmail", mailbox: "me@x.co", inbox: [{ id: "m1", threadId: "t1", from: "Mona", fromEmail: "Mona <mona@acme.com>", subject: "Contract", snippet: "Send it", unread: true, timestamp: new Date(NOW - 3600_000).toISOString(), labels: ["INBOX"], bulk: false }] }),
      thread: async () => null,
      complete: async () => { aiCalls++; return "{}"; },
    };
    const r = await scanMailbox({ userId: "owner1", workspaceId: "wsA", teamId: null }, new Date(NOW), deps);
    assert.equal(r.status, "plan_limit");
    assert.equal(aiCalls, 0);
    assert.equal(saved.at(-1).update.newestAt, null, "the scan cursor does not move past unread mail");
  });

  await check("no keys: no limits, no DB reads, today's behaviour", async () => {
    keysOff();
    for (const m of ["subscription", "emailProposal", "workspaceMember", "invite", "account"]) D(m, explode(m));
    assert.equal(B.billingEnabled(), false);
    assert.equal(await B.proposalLimitReached("wsA"), false);
    assert.equal(await B.seatLimitReached("wsA", "tA", true), false);
    assert.equal(await B.inboxLimitReached("owner1", "wsA", "azure-ad"), false);
    assert.deepEqual(B.limitsForPlan("FREE"), B.NO_LIMITS);
    const billing = await require("@/app/api/billing/route").GET();
    const body = await billing.json();
    assert.equal(body.enabled, false);
    assert.equal(body.checkout, null);
    assert.equal(body.limits, null);
    const portal = await require("@/app/api/billing/portal/route").POST({ json: async () => ({}) } as any);
    assert.equal(portal.status, 404);
    const hook = await require("@/app/api/billing/webhook/route").POST({ text: async () => "{}", headers: new Headers() } as any);
    assert.equal(hook.status, 404);
    installDb();
  });

  await check("only owners manage billing", async () => {
    keysOn();
    const portalRoute = require("@/app/api/billing/portal/route");
    const billingRoute = require("@/app/api/billing/route");
    role = "ADMIN";
    assert.equal((await portalRoute.POST({ json: async () => ({ action: "cancel" }) } as any)).status, 403);
    role = "MEMBER";
    assert.equal((await portalRoute.POST({ json: async () => ({ action: "manage" }) } as any)).status, 403);
    const member = await (await billingRoute.GET()).json();
    assert.equal(member.isOwner, false);
    assert.equal(member.checkout, null, "no checkout for non-owners");
    role = "OWNER";
    subs.set("wsA", { workspaceId: "wsA", plan: "PRO", status: "active", paddleCustomerId: "ctm_1", paddleSubscriptionId: "sub_1" });
    const owner = await (await billingRoute.GET()).json();
    assert.equal(owner.isOwner, true);
    assert.equal(owner.checkout.prices.PRO, "pri_pro");
    assert.equal(owner.checkout.environment, "sandbox");
    assert.equal(owner.hasSubscription, true);
    assert.equal(owner.limits.proposalsPerMonth, null, "unlimited serializes as null");
    const calls: any[] = [];
    const urls = await B.createPortalSession("ctm_1", "sub_1", KEYS as any, (async (url: string, init: any) => {
      calls.push({ url, init });
      return { ok: true, json: async () => ({ data: { urls: { general: { overview: "https://portal/o" }, subscriptions: [{ id: "sub_1", cancel_subscription: "https://portal/c", view_subscription: "https://portal/v" }] } } }) };
    }) as any);
    assert.deepEqual(urls, { overview: "https://portal/o", cancel: "https://portal/c", view: "https://portal/v" });
    assert.equal(calls[0].url, "https://sandbox-api.paddle.com/customers/ctm_1/portal-sessions");
    assert.equal(calls[0].init.headers.Authorization, "Bearer pdl_sdbx_apikey_test");
    assert.deepEqual(JSON.parse(calls[0].init.body), { subscription_ids: ["sub_1"] });
    assert.equal(B.paddleApiBase({ ...KEYS, NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "live_x" }), "https://api.paddle.com");
    assert.equal(B.paddleApiBase({ ...KEYS, PADDLE_ENV: "production" }), "https://api.paddle.com");
  });

  console.log(results.join("\n"));
  console.log(`\nbilling: ${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})();
