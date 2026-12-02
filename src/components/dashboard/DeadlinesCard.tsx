"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { groupAssignments } from "@/lib/study";

export interface StudyAssignment {
  id: string;
  title: string;
  dueAt: string;
  notes: string | null;
  doneAt: string | null;
  courseId: string | null;
  course: { id: string; name: string; code: string | null } | null;
}

export const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "in 2 days", "3 hours ago". */
export function relativeDue(iso: string, now: Date): string {
  const diff = new Date(iso).getTime() - now.getTime();
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return rtf.format(0, "minute");
}

/** "Tue, Dec 3, 11:59 PM" in the browser's zone. */
export function dueDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Student dashboard: what's due soon, with a way into /study. */
export function DeadlinesCard({ className, assignments }: { className?: string; assignments?: StudyAssignment[] | null }) {
  const [fetched, setItems] = useState<StudyAssignment[] | null>(null);
  const [failed, setFailed] = useState(false);
  // A parent that already loaded the list passes it in (null while loading); otherwise fetch it here.
  const items = assignments !== undefined ? assignments : fetched;
  useEffect(() => {
    if (assignments !== undefined) return;
    fetch("/api/assignments")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d: { assignments?: StudyAssignment[] }) => setItems(d.assignments ?? []))
      .catch(() => setFailed(true));
  }, [assignments]);

  const now = new Date();
  const g = items ? groupAssignments(items, now, browserZone()) : null;
  const next = g ? [...g.overdue, ...g.today, ...g.week, ...g.later].slice(0, 5) : [];

  return (
    <Panel className={`p-5 ${className ?? ""}`}>
      <div className="flex items-center justify-between mb-4">
        <Link href="/study" className="flex items-center gap-2 hover:text-brass transition-colors">
          <GraduationCap className="w-4 h-4 text-brass" strokeWidth={1.75} />
          <h3 className="font-display text-lg">Deadlines</h3>
        </Link>
        <Link href="/study" className="text-xs text-brass font-medium hover:underline">
          Open Study →
        </Link>
      </div>
      {failed ? (
        <p className="text-xs text-muted">Couldn&apos;t load deadlines. Refresh to try again.</p>
      ) : !g ? (
        <p className="text-xs text-muted">Loading...</p>
      ) : next.length === 0 ? (
        <p className="text-xs text-muted">
          Nothing due.{" "}
          <Link href="/study" className="text-brass font-medium hover:underline">
            Add your courses and assignments →
          </Link>
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2.5 mb-4">
            {(
              [
                ["Overdue", g.overdue.length],
                ["Due today", g.today.length],
                ["This week", g.week.length],
              ] as const
            ).map(([label, n]) => (
              <div key={label} className="rounded-xl bg-panel-2 p-3">
                <span className="block font-display text-[22px] leading-7">{n}</span>
                <span className="block text-xs text-muted">{label}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            {next.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate" dir="auto">
                  {a.title}
                  {a.course && <span className="text-muted text-xs ms-2">{a.course.code || a.course.name}</span>}
                </span>
                <span
                  className={`text-xs shrink-0 ${new Date(a.dueAt).getTime() < now.getTime() ? "text-signal" : "text-muted"}`}
                  title={dueDate(a.dueAt)}
                >
                  {relativeDue(a.dueAt, now)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}
