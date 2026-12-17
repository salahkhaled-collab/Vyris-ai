import { createHmac, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { PLAN_LIMITS, type Limits, type Plan } from "@/lib/pricing";

export { PLAN_LIMITS, type Limits, type Plan };

export const NO_LIMITS: Limits = { inboxes: Infinity, proposalsPerMonth: Infinity, seats: Infinity };

const PAID_STATUSES = new Set(["active", "trialing", "past_due"]);
const SIGNATURE_TOLERANCE_SECONDS = 300;

type Env = Record<string, string | undefined>;

export function billingEnabled(env: Env = process.env): boolean {
  return Boolean(
    env.PADDLE_API_KEY &&
      env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN &&
      env.PADDLE_WEBHOOK_SECRET &&
      env.PADDLE_PRICE_PRO &&
      env.PADDLE_PRICE_TEAM
  );
}

export function paddleEnvironment(env: Env = process.env): "sandbox" | "production" {
  if (env.PADDLE_ENV === "sandbox" || env.PADDLE_ENV === "production") return env.PADDLE_ENV;
  return env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN?.startsWith("test_") ? "sandbox" : "production";
}

export function paddleApiBase(env: Env = process.env): string {
  return paddleEnvironment(env) === "sandbox" ? "https://sandbox-api.paddle.com" : "https://api.paddle.com";
}

export function planForPrice(priceId: unknown, env: Env = process.env): Plan | null {
  if (typeof priceId !== "string" || !priceId) return null;
  if (priceId === env.PADDLE_PRICE_PRO) return "PRO";
  if (priceId === env.PADDLE_PRICE_TEAM) return "TEAM";
  return null;
}

export function effectivePlan(row: { plan: Plan; status: string | null } | null | undefined): Plan {
  return row && row.status && PAID_STATUSES.has(row.status) ? row.plan : "FREE";
}

export function limitsForPlan(plan: Plan, env: Env = process.env): Limits {
  return billingEnabled(env) ? PLAN_LIMITS[plan] : NO_LIMITS;
}

export async function workspacePlan(workspaceId: string): Promise<Plan> {
  const row = await prisma.subscription.findUnique({ where: { workspaceId }, select: { plan: true, status: true } });
  return effectivePlan(row);
}

export async function workspaceLimits(workspaceId: string): Promise<Limits> {
  if (!billingEnabled()) return NO_LIMITS;
  return PLAN_LIMITS[await workspacePlan(workspaceId)];
}

export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function proposalsThisMonth(workspaceId: string, now = new Date()): Promise<number> {
  return prisma.emailProposal.count({ where: { createdAt: { gte: monthStart(now) }, item: { workspaceId } } });
}

export async function proposalLimitReached(workspaceId: string, now = new Date()): Promise<boolean> {
  if (!billingEnabled()) return false;
  const { proposalsPerMonth } = await workspaceLimits(workspaceId);
  if (proposalsPerMonth === Infinity) return false;
  return (await proposalsThisMonth(workspaceId, now)) >= proposalsPerMonth;
}

export async function seatsUsed(workspaceId: string, teamId: string | null, now = new Date()): Promise<number> {
  const [members, invites] = await Promise.all([
    prisma.workspaceMember.count({ where: { workspaceId } }),
    teamId ? prisma.invite.count({ where: { teamId, status: "pending", expiresAt: { gt: now } } }) : Promise.resolve(0),
  ]);
  return members + invites;
}

export async function seatLimitReached(workspaceId: string, teamId: string | null, countInvites: boolean): Promise<boolean> {
  if (!billingEnabled()) return false;
  const { seats } = await workspaceLimits(workspaceId);
  if (seats === Infinity) return false;
  const used = countInvites ? await seatsUsed(workspaceId, teamId) : await prisma.workspaceMember.count({ where: { workspaceId } });
  return used >= seats;
}

export function isMailAccount(a: { provider: string; scope: string | null }, outlookProvider: string): boolean {
  if (a.provider === outlookProvider) return true;
  return a.provider === "google" && (a.scope ?? "").includes("gmail");
}

export async function inboxLimitReached(userId: string, workspaceId: string, outlookProvider: string): Promise<boolean> {
  if (!billingEnabled()) return false;
  const { inboxes } = await workspaceLimits(workspaceId);
  if (inboxes === Infinity) return false;
  const accounts = await prisma.account.findMany({
    where: { userId, provider: { in: ["google", outlookProvider] } },
    select: { provider: true, scope: true },
  });
  return accounts.filter((a) => isMailAccount(a, outlookProvider)).length >= inboxes;
}

export const UPGRADE_HINT = "Upgrade in Settings → Billing to raise this limit.";

export function verifyPaddleSignature(
  header: string | null | undefined,
  rawBody: string,
  secret: string,
  nowMs = Date.now()
): boolean {
  if (!header || !secret) return false;
  let ts: string | null = null;
  const sigs: string[] = [];
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "ts") ts = value;
    else if (key === "h1" && value) sigs.push(value);
  }
  if (!ts || !/^\d+$/.test(ts) || sigs.length === 0) return false;
  if (Math.abs(nowMs - Number(ts) * 1000) > SIGNATURE_TOLERANCE_SECONDS * 1000) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${ts}:${rawBody}`, "utf8").digest("hex"));
  return sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export function signPaddlePayload(rawBody: string, secret: string, tsSeconds: number): string {
  return `ts=${tsSeconds};h1=${createHmac("sha256", secret).update(`${tsSeconds}:${rawBody}`, "utf8").digest("hex")}`;
}

export interface PaddleEvent {
  event_id?: unknown;
  event_type?: unknown;
  occurred_at?: unknown;
  data?: Record<string, unknown> | null;
}

export interface BillingChange {
  workspaceId: string | null;
  subscriptionId: string | null;
  customerId: string | null;
  state: {
    plan: Plan;
    status: string;
    trialEndsAt: Date | null;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
  } | null;
}

const SUBSCRIPTION_EVENTS = new Set([
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "subscription.past_due",
  "subscription.activated",
  "subscription.trialing",
  "subscription.paused",
  "subscription.resumed",
]);

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const date = (v: unknown): Date | null => {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export function mapPaddleEvent(event: PaddleEvent, env: Env = process.env): BillingChange | null {
  const type = str(event.event_type);
  const data = obj(event.data);
  if (!type || !data) return null;
  const workspaceId = str(obj(data.custom_data)?.workspaceId);

  if (type === "transaction.completed") {
    const subscriptionId = str(data.subscription_id);
    if (!subscriptionId) return null;
    return { workspaceId, subscriptionId, customerId: str(data.customer_id), state: null };
  }
  if (!SUBSCRIPTION_EVENTS.has(type)) return null;

  const items = Array.isArray(data.items) ? data.items.map(obj).filter((i): i is Record<string, unknown> => !!i) : [];
  const item = items.find((i) => planForPrice(obj(i.price)?.id, env));
  const status = str(data.status);
  if (!item || !status) return null;
  const plan = planForPrice(obj(item.price)?.id, env)!;
  const period = obj(data.current_billing_period);
  const scheduled = obj(data.scheduled_change);
  return {
    workspaceId,
    subscriptionId: str(data.id),
    customerId: str(data.customer_id),
    state: {
      plan,
      status,
      trialEndsAt: status === "trialing" ? date(obj(item.trial_dates)?.ends_at) ?? date(period?.ends_at) : null,
      currentPeriodEnd: date(period?.ends_at),
      cancelAtPeriodEnd: scheduled?.action === "cancel",
    },
  };
}

export type ApplyResult = "applied" | "duplicate" | "ignored" | "stale";

function isUnique(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

export async function applyPaddleEvent(event: PaddleEvent, env: Env = process.env): Promise<ApplyResult> {
  const eventId = str(event.event_id);
  const type = str(event.event_type);
  const occurredAt = date(event.occurred_at);
  if (!eventId || !type || !occurredAt) return "ignored";
  const change = mapPaddleEvent(event, env);
  if (!change) return "ignored";

  try {
    return await prisma.$transaction(async (tx) => {
      if (await tx.billingEvent.findUnique({ where: { id: eventId }, select: { id: true } })) return "duplicate";
      await tx.billingEvent.create({ data: { id: eventId, type } });

      const bySub = change.subscriptionId
        ? await tx.subscription.findUnique({ where: { paddleSubscriptionId: change.subscriptionId } })
        : null;
      let workspaceId = bySub?.workspaceId ?? null;
      if (!workspaceId && change.workspaceId) {
        const ws = await tx.workspace.findUnique({ where: { id: change.workspaceId }, select: { id: true } });
        workspaceId = ws?.id ?? null;
      }
      if (!workspaceId) return "ignored";

      const current = bySub ?? (await tx.subscription.findUnique({ where: { workspaceId } }));
      const link: { paddleSubscriptionId?: string; paddleCustomerId?: string } = {
        ...(change.subscriptionId ? { paddleSubscriptionId: change.subscriptionId } : {}),
        ...(change.customerId ? { paddleCustomerId: change.customerId } : {}),
      };
      if (!change.state) {
        if (current?.paddleSubscriptionId && current.paddleSubscriptionId !== change.subscriptionId && effectivePlan(current) !== "FREE") {
          return "ignored";
        }
        await tx.subscription.upsert({
          where: { workspaceId },
          create: { ...link, workspaceId },
          update: link,
        });
        return "applied";
      }
      if (current?.lastEventAt && occurredAt < current.lastEventAt && current.paddleSubscriptionId === change.subscriptionId) {
        return "stale";
      }
      if (
        current?.paddleSubscriptionId &&
        change.subscriptionId &&
        current.paddleSubscriptionId !== change.subscriptionId &&
        effectivePlan(current) !== "FREE" &&
        effectivePlan({ plan: change.state.plan, status: change.state.status }) === "FREE"
      ) {
        return "ignored";
      }
      const state = { ...change.state, lastEventAt: occurredAt };
      await tx.subscription.upsert({
        where: { workspaceId },
        create: { ...link, workspaceId, ...state },
        update: { ...link, ...state },
      });
      return "applied";
    });
  } catch (err) {
    if (isUnique(err)) return "duplicate";
    throw err;
  }
}

export interface PortalUrls {
  overview: string;
  cancel: string | null;
  view: string | null;
}

export async function createPortalSession(
  customerId: string,
  subscriptionId: string | null,
  env: Env = process.env,
  fetcher: typeof fetch = fetch
): Promise<PortalUrls | null> {
  const res = await fetcher(`${paddleApiBase(env)}/customers/${encodeURIComponent(customerId)}/portal-sessions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.PADDLE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(subscriptionId ? { subscription_ids: [subscriptionId] } : {}),
  });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as {
    data?: { urls?: { general?: { overview?: string }; subscriptions?: { cancel_subscription?: string; view_subscription?: string }[] } };
  } | null;
  const urls = body?.data?.urls;
  if (!urls?.general?.overview) return null;
  const sub = urls.subscriptions?.[0];
  return { overview: urls.general.overview, cancel: sub?.cancel_subscription ?? null, view: sub?.view_subscription ?? null };
}
