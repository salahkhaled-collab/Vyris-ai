import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { VyrisMark } from "@/components/ui/VyrisMark";
import { cn } from "@/lib/utils";
import { billingEnabled } from "@/lib/billing";
import { PLAN_CARDS, TRIAL_DAYS } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Pricing",
  description: `Vyris pricing: a free plan, Pro at $19 a month with a ${TRIAL_DAYS}-day free trial, and Team at $49 a month for up to 5 people.`,
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  const live = billingEnabled();

  return (
    <div className="min-h-screen overflow-x-hidden bg-ink text-ink-text">
      <header className="sticky top-0 z-40 border-b border-line bg-ink/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="group flex items-center gap-3">
            <VyrisMark size="md" className="transition-transform group-hover:scale-105" />
            <span className="font-display text-lg tracking-wide">Vyris</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/login" className="hidden text-sm text-muted transition-colors hover:text-ink-text sm:inline">
              Log in
            </Link>
            <Link href="/signup" className="rounded-lg bg-brass px-4 py-2 text-sm font-medium text-white transition-transform hover:-translate-y-0.5">
              Get started free
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-20 pt-16 lg:pb-28 lg:pt-24">
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted">Pricing</div>
          <h1 className="mt-3 font-display text-5xl leading-[1.04] tracking-tight sm:text-6xl">
            Simple plans per workspace.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
            Start free. Upgrade when Vyris is saving you real time. Every paid plan is monthly and you can cancel any time.
          </p>
          {!live && (
            <p className="mt-6 max-w-xl rounded-2xl border border-line bg-panel p-5 text-sm text-muted">
              Vyris is free for everyone while we&apos;re early. Paid plans are coming soon, and we&apos;ll tell you before
              anything changes.
            </p>
          )}

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
            {PLAN_CARDS.map((card) => {
              const featured = card.plan === "PRO";
              return (
                <div
                  key={card.plan}
                  className={cn(
                    "flex flex-col rounded-2xl border bg-panel p-6 shadow-xl",
                    featured ? "border-brass" : "border-line"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-2xl">{card.name}</h2>
                    {featured && (
                      <span className="rounded-full bg-brass-soft px-2.5 py-0.5 text-[11px] font-medium text-brass">
                        {TRIAL_DAYS}-day free trial
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-muted">{card.audience}</p>
                  <div className="mt-6">
                    <span className="font-display text-5xl">${card.price}</span>
                    <span className="text-sm text-muted"> / month</span>
                  </div>
                  <ul className="mt-6 flex-1 space-y-2.5">
                    {card.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-brass" strokeWidth={2} />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/signup"
                    className={cn(
                      "group mt-8 flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm font-medium transition-transform hover:-translate-y-0.5",
                      featured ? "bg-brass text-white" : "border border-line bg-panel-2 text-ink-text"
                    )}
                  >
                    {card.plan === "FREE" || !live ? "Get started free" : card.plan === "PRO" ? "Start free trial" : "Start with Team"}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2} />
                  </Link>
                </div>
              );
            })}
          </div>

          <p className="mt-8 max-w-2xl text-xs leading-relaxed text-muted">
            Prices are in US dollars. Payments are handled by Paddle, our merchant of record, which may add sales tax or
            VAT at checkout. Email suggestions on paid plans still follow the daily AI fair-use limits.
          </p>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-xs text-muted sm:flex-row">
          <div className="flex items-center gap-2">
            <VyrisMark size="sm" />
            <span>© {new Date().getFullYear()} Vyris. Built in Cairo.</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="transition-colors hover:text-ink-text">Privacy</Link>
            <Link href="/terms" className="transition-colors hover:text-ink-text">Terms</Link>
            <Link href="/login" className="transition-colors hover:text-ink-text">Log in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
