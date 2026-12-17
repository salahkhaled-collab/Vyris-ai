"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, ClipboardCheck, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";

type Summary = { review: number; overdue: number; dueToday: number; unread: number };

const tile = "rounded-2xl border border-line bg-panel p-3 sm:p-4 text-left flex flex-col gap-1 min-w-0 hover:bg-brass-soft/40 transition-colors";

function openBell() {
  const bell = document.querySelector<HTMLButtonElement>('button[aria-label^="Notifications"]');
  bell?.scrollIntoView({ block: "nearest" });
  bell?.click();
}

export function NeedsActionCard() {
  const [s, setS] = useState<Summary | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/dashboard/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Summary | null) => active && setS(d))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!s) return null;
  const due = s.overdue + s.dueToday;
  const label = "text-[11px] sm:text-xs text-muted leading-4";
  const count = (n: number, warn = false) => cn("font-display text-2xl leading-8", n > 0 ? (warn ? "text-[#a4561b]" : "text-brass") : "text-muted");

  return (
    <section aria-label="Needs your action" className="grid grid-cols-3 gap-2 sm:gap-3">
      <Link href="/review" className={tile}>
        <ClipboardCheck className="w-4 h-4 text-brass" strokeWidth={1.75} />
        <span className={count(s.review)}>{s.review}</span>
        <span className={label}>{s.review === 1 ? "suggestion waits" : "suggestions wait"} in Review</span>
      </Link>
      <Link href="/tasks?view=list" className={tile}>
        <ListChecks className="w-4 h-4 text-brass" strokeWidth={1.75} />
        <span className={count(due, s.overdue > 0)}>{due}</span>
        <span className={label}>
          {s.overdue > 0 ? `tasks due today or late (${s.overdue} late)` : "tasks due today"}
        </span>
      </Link>
      <button type="button" onClick={openBell} className={tile}>
        <Bell className="w-4 h-4 text-brass" strokeWidth={1.75} />
        <span className={count(s.unread)}>{s.unread}</span>
        <span className={label}>unread {s.unread === 1 ? "notification" : "notifications"}</span>
      </button>
    </section>
  );
}
