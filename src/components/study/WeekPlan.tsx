"use client";

import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { planWeek } from "@/lib/study";
import { browserZone, type StudyAssignment } from "@/components/dashboard/DeadlinesCard";

const dayName = (start: Date, i: number) =>
  i === 0 ? "Today" : i === 1 ? "Tomorrow" : start.toLocaleDateString(undefined, { weekday: "long" });

/** "Plan for this week": 1-hour study sessions spread before each deadline. Renders nothing when there's nothing to plan. */
export function WeekPlan({ assignments, className }: { assignments: StudyAssignment[]; className?: string }) {
  const plan = planWeek(assignments, new Date(), browserZone());
  if (!plan.days.some((d) => d.sessions.length > 0)) return null;
  return (
    <Panel className={cn("overflow-hidden", className)}>
      <div className="px-5 py-3 border-b border-line">
        <h3 className="text-sm font-medium">Plan for this week</h3>
        <p className="text-xs text-muted mt-0.5">
          About 2 hours per assignment, in 1-hour sessions, finished a day before it&apos;s due.
        </p>
      </div>
      <div className="divide-y divide-line">
        {plan.days.map((d, i) =>
          d.sessions.length === 0 ? null : (
            <div key={i} className="px-5 py-3 flex gap-4">
              <div className="w-24 shrink-0 text-xs font-medium pt-0.5">{dayName(d.start, i)}</div>
              <ul className="flex-1 min-w-0 space-y-1">
                {d.sessions.map((s, j) => (
                  <li key={j} dir="auto" className={cn("text-sm truncate", s.overdue && "text-red-500")}>
                    1h · {s.title}
                    {s.overdue && <span className="text-xs"> (overdue)</span>}
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
      </div>
      {plan.unplanned > 0 && (
        <div className="px-5 py-2 border-t border-line text-xs text-muted">
          {plan.unplanned} more hour{plan.unplanned === 1 ? "" : "s"} didn&apos;t fit (max 3 a day).
        </div>
      )}
    </Panel>
  );
}
