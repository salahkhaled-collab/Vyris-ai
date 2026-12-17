"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { checklistProgress, type ChecklistState } from "@/lib/onboarding";

const DISMISS_KEY = "vyris.getStarted.v2.dismissed";

const btn = "text-xs font-medium px-3 py-1.5 rounded-lg bg-brass text-white inline-flex items-center gap-1 whitespace-nowrap";

const STEPS: { key: keyof ChecklistState; title: string; detail: string; href: string; action: string }[] = [
  {
    key: "inbox",
    title: "Connect your inbox",
    detail: "Gmail or Outlook. Vyris reads new email and suggests tasks and replies. Nothing is sent without your OK.",
    href: "/settings/integrations",
    action: "Connect",
  },
  {
    key: "approved",
    title: "Approve your first suggestion",
    detail: "Open Review, check a suggested task or reply, and approve it. The task stays linked to the email.",
    href: "/review",
    action: "Open Review",
  },
  {
    key: "calendarSync",
    title: "Turn on calendar sync",
    detail: "Task deadlines appear in your Google or Outlook calendar.",
    href: "/calendar",
    action: "Open Calendar",
  },
  {
    key: "teammate",
    title: "Invite a teammate",
    detail: "Share client projects and assign tasks. Skip this if you work alone.",
    href: "/contacts?tab=team",
    action: "Invite",
  },
];

export function GetStartedCard() {
  const [state, setState] = useState<ChecklistState | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(DISMISS_KEY) === "1");
    } catch {
    }
    let active = true;
    fetch("/api/onboarding/checklist")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ChecklistState | null) => active && setState(d))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (hidden || !state) return null;
  const progress = checklistProgress(state);
  if (progress.complete) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
    }
    setHidden(true);
  }

  return (
    <section aria-label="Get started" className="mb-6 rounded-2xl border border-line bg-panel p-5">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="font-display text-xl">Get started</h2>
          <p className="text-xs text-muted mt-0.5">
            {progress.done} of {progress.total} done
          </p>
        </div>
        <button onClick={dismiss} aria-label="Hide the Get started card" className="p-1 rounded hover:bg-black/[0.06]">
          <X className="w-4 h-4 text-muted" strokeWidth={1.75} />
        </button>
      </div>
      <ol className="space-y-3">
        {STEPS.map((s, i) => {
          const done = state[s.key];
          return (
            <li key={s.key} className="flex flex-wrap items-center gap-3">
              <span
                className={
                  done
                    ? "w-5 h-5 rounded-full bg-signal text-white flex items-center justify-center shrink-0"
                    : `w-5 h-5 rounded-full border shrink-0 flex items-center justify-center text-[10px] tabular-nums ${progress.next === s.key ? "border-brass text-brass" : "border-line text-muted"}`
                }
                aria-label={done ? "Done" : "Not done"}
              >
                {done ? <Check className="w-3 h-3" strokeWidth={2.5} /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className={done ? "text-sm text-muted line-through" : "text-sm font-medium"}>{s.title}</div>
                {!done && <div className="text-xs text-muted">{s.detail}</div>}
              </div>
              {!done && (
                <Link href={s.href} className={btn}>
                  {s.action}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
