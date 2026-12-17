"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { Topbar } from "@/components/layout/Topbar";
import { ErrorState } from "@/components/ui/ErrorState";
import { PLAN_CARDS, PLAN_NAMES, TRIAL_DAYS, type Plan } from "@/lib/pricing";

interface BillingState {
  enabled: boolean;
  isOwner: boolean;
  workspaceName: string;
  plan: Plan;
  status: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasSubscription: boolean;
  limits: { inboxes: number | null; proposalsPerMonth: number | null; seats: number | null } | null;
  usage: { inboxes: number; proposalsThisMonth: number; seats: number } | null;
  checkout: { token: string; environment: "sandbox" | "production"; prices: Record<"PRO" | "TEAM", string>; workspaceId: string; email: string | null } | null;
}

interface PaddleGlobal {
  Environment: { set(env: string): void };
  Initialize(opts: { token: string }): void;
  Checkout: { open(opts: Record<string, unknown>): void };
}

let paddleReady: Promise<PaddleGlobal> | null = null;

function loadPaddle(token: string, environment: string): Promise<PaddleGlobal> {
  if (paddleReady) return paddleReady;
  paddleReady = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.async = true;
    script.onload = () => {
      const paddle = (window as unknown as { Paddle?: PaddleGlobal }).Paddle;
      if (!paddle) return reject(new Error("paddle_missing"));
      if (environment === "sandbox") paddle.Environment.set("sandbox");
      paddle.Initialize({ token });
      resolve(paddle);
    };
    script.onerror = () => {
      paddleReady = null;
      reject(new Error("paddle_load_failed"));
    };
    document.head.appendChild(script);
  });
  return paddleReady;
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;

function daysLeft(iso: string | null): number | null {
  if (!iso) return null;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

function usageLine(label: string, used: number, limit: number | null) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted">{label}</span>
      <span className="text-ink-text">
        {used}
        {limit === null ? " · unlimited" : ` of ${limit}`}
      </span>
    </div>
  );
}

export default function BillingPage() {
  const [state, setState] = useState<BillingState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const res = await fetch("/api/billing").catch(() => null);
    if (!res?.ok) {
      setLoadFailed(true);
      return;
    }
    setState(await res.json());
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("limit") === "inbox") {
      setNotice("Your plan's connected-inbox limit is reached, so that inbox wasn't connected. Upgrade to connect another one.");
    }
    if (params.get("checkout") === "success") {
      setNotice("Thanks! Your plan updates as soon as Paddle confirms the payment, usually within a few seconds.");
      const t = window.setTimeout(() => void load(), 5_000);
      void load();
      return () => window.clearTimeout(t);
    }
    void load();
  }, [load]);

  async function upgrade(plan: "PRO" | "TEAM") {
    if (!state?.checkout) return;
    setBusy(plan);
    setError(null);
    try {
      const paddle = await loadPaddle(state.checkout.token, state.checkout.environment);
      paddle.Checkout.open({
        items: [{ priceId: state.checkout.prices[plan], quantity: 1 }],
        customData: { workspaceId: state.checkout.workspaceId },
        ...(state.checkout.email ? { customer: { email: state.checkout.email } } : {}),
        settings: { displayMode: "overlay", successUrl: `${window.location.origin}/settings/billing?checkout=success` },
      });
    } catch {
      setError("Couldn't open the checkout. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function portal(action: "manage" | "cancel") {
    setBusy(action);
    setError(null);
    const res = await fetch("/api/billing/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { url?: string; message?: string } | null;
    setBusy(null);
    if (res?.ok && data?.url) {
      window.location.assign(data.url);
      return;
    }
    setError(data?.message ?? "Couldn't open the billing portal. Try again.");
  }

  const trial = state?.status === "trialing" ? daysLeft(state.trialEndsAt) : null;
  const canBuy = Boolean(state?.enabled && state.isOwner && state.checkout && !state.hasSubscription);

  return (
    <div className="flex-1 flex flex-col overflow-y-auto scroll-thin">
      <Topbar eyebrow="Settings" title="Billing" />

      <div className="max-w-2xl w-full mx-auto px-6 lg:px-10 py-10 space-y-8">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink-text transition-colors">
          <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
          Settings
        </Link>

        {notice && (
          <div className="bg-brass-soft border border-brass/30 rounded-2xl px-5 py-4 text-sm text-ink-text" role="status">
            {notice}
          </div>
        )}
        {loadFailed && <ErrorState message="Couldn't load billing." onRetry={() => void load()} />}

        {state && (
          <section className="bg-panel border border-line rounded-2xl p-6">
            <h2 className="font-display text-xl mb-1">Current plan</h2>
            <p className="text-sm text-muted mb-4">{state.workspaceName}</p>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-4">
              <span className="font-display text-3xl">{PLAN_NAMES[state.plan]}</span>
              {trial !== null && (
                <span className="text-sm text-brass">
                  Trial · {trial} day{trial === 1 ? "" : "s"} left
                </span>
              )}
              {state.status === "past_due" && <span className="text-sm text-red-500">Payment overdue</span>}
            </div>
            {!state.enabled && (
              <p className="text-sm text-muted">
                Vyris is free while we&apos;re early. Paid plans are coming soon, and nothing you use today is limited.
              </p>
            )}
            {state.enabled && state.currentPeriodEnd && state.plan !== "FREE" && (
              <p className="text-sm text-muted mb-4">
                {state.cancelAtPeriodEnd ? "Ends on " : trial !== null ? "First payment on " : "Renews on "}
                {fmtDate(state.currentPeriodEnd)}
              </p>
            )}
            {state.limits && state.usage && (
              <div className="space-y-2 border-t border-line pt-4">
                {usageLine("Connected inboxes (you)", state.usage.inboxes, state.limits.inboxes)}
                {usageLine("Email suggestions this month", state.usage.proposalsThisMonth, state.limits.proposalsPerMonth)}
                {usageLine("Seats and pending invites", state.usage.seats, state.limits.seats)}
              </div>
            )}
            {state.enabled && state.hasSubscription && state.isOwner && (
              <div className="flex flex-wrap gap-3 mt-5">
                <button
                  onClick={() => void portal("manage")}
                  disabled={busy !== null}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-brass text-white disabled:opacity-50"
                >
                  {busy === "manage" ? "Opening…" : "Manage subscription"}
                </button>
                {!state.cancelAtPeriodEnd && (
                  <button
                    onClick={() => void portal("cancel")}
                    disabled={busy !== null}
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500/10 text-red-500 hover:bg-red-500/15 transition-colors disabled:opacity-50"
                  >
                    {busy === "cancel" ? "Opening…" : "Cancel subscription"}
                  </button>
                )}
              </div>
            )}
            {state.enabled && !state.isOwner && (
              <p className="text-sm text-muted mt-4">Only the workspace owner can change billing.</p>
            )}
            {error && <div className="text-sm text-red-500 mt-4" role="alert">{error}</div>}
          </section>
        )}

        {state && (
          <section className="space-y-4">
            {PLAN_CARDS.filter((c) => c.plan !== "FREE").map((card) => {
              const current = state.plan === card.plan;
              const paid = card.plan as "PRO" | "TEAM";
              return (
                <div
                  key={card.plan}
                  className={`bg-panel border rounded-2xl p-6 ${current ? "border-brass" : "border-line"}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
                    <h3 className="font-display text-xl">{card.name}</h3>
                    <span className="text-sm text-muted">
                      <span className="font-display text-2xl text-ink-text">${card.price}</span> / month
                    </span>
                  </div>
                  <p className="text-sm text-muted mb-4">{card.audience}</p>
                  <ul className="space-y-1.5 mb-5">
                    {card.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm">
                        <Check className="w-4 h-4 text-brass mt-0.5 shrink-0" strokeWidth={2} />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {current ? (
                    <span className="text-sm text-brass">Your current plan</span>
                  ) : !state.enabled ? (
                    <button disabled className="px-4 py-2 rounded-lg text-sm font-medium bg-panel-2 text-muted cursor-not-allowed">
                      Coming soon
                    </button>
                  ) : canBuy ? (
                    <button
                      onClick={() => void upgrade(paid)}
                      disabled={busy !== null}
                      className="px-4 py-2 rounded-lg text-sm font-medium bg-brass text-white disabled:opacity-50"
                    >
                      {busy === paid ? "Opening…" : paid === "PRO" ? `Start ${TRIAL_DAYS}-day free trial` : "Upgrade to Team"}
                    </button>
                  ) : state.hasSubscription && state.isOwner ? (
                    <span className="text-sm text-muted">Switch plans from Manage subscription.</span>
                  ) : null}
                </div>
              );
            })}
            <p className="text-xs text-muted">
              Payments are handled by Paddle, our merchant of record. Prices exclude any sales tax Paddle adds at checkout.{" "}
              <Link href="/pricing" className="text-brass hover:underline">Compare plans</Link>
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
