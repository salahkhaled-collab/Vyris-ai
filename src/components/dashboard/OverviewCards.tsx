"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useLoad } from "@/lib/use-load";
import { ErrorState } from "@/components/ui/ErrorState";
import { eventHref, eventSentence, relativeTime, type FeedEvent } from "@/lib/activity-format";
import { myOpenTasks, dueLabel, type MyTask } from "@/lib/overview";

export function MyTasksBody({ limit = 6 }: { limit?: number }) {
  const { data: tasks, failed, retry } = useLoad("/api/tasks?mine=1", (d) => myOpenTasks((d.tasks ?? []) as MyTask[], limit));
  if (failed) return <ErrorState message="Couldn't load your tasks." onRetry={retry} />;
  if (tasks === null) return <p className="text-xs text-muted">Loading...</p>;
  if (tasks.length === 0)
    return (
      <p className="text-xs text-muted">
        Nothing assigned to you.{" "}
        <Link href="/tasks" className="text-brass font-medium hover:underline">
          Open tasks →
        </Link>
      </p>
    );
  const now = new Date();
  return (
    <div className="space-y-2">
      {tasks.map((t) => {
        const due = dueLabel(t.dueDate, now);
        return (
          <Link key={t.id} href={`/tasks?projectId=${encodeURIComponent(t.project?.id ?? "")}`} className="flex items-center justify-between gap-2 text-sm hover:text-brass">
            <span dir="auto" className="truncate">
              {t.status === "BLOCKED" && <span className="text-red-500 text-xs me-1">Blocked</span>}
              {t.title}
              {t.project && <span className="text-xs text-muted ms-2">{t.project.title}</span>}
            </span>
            {due && <span className={cn("text-xs shrink-0", due.overdue ? "text-red-500" : "text-muted")}>{due.text}</span>}
          </Link>
        );
      })}
    </div>
  );
}

export function TeamActivityBody({ limit = 6 }: { limit?: number }) {
  const { data: events, failed, retry } = useLoad(`/api/feed?limit=${limit}`, (d) => (d.events ?? []) as FeedEvent[]);
  if (failed) return <ErrorState message="Couldn't load activity." onRetry={retry} />;
  if (events === null) return <p className="text-xs text-muted">Loading...</p>;
  if (events.length === 0) return <p className="text-xs text-muted">No activity yet.</p>;
  const now = new Date();
  return (
    <div className="space-y-2">
      {events.map((e) => {
        const href = eventHref(e);
        const text = (
          <>
            <span dir="auto" className="truncate">{eventSentence(e)}</span>
            <span className="text-xs text-muted shrink-0">{relativeTime(new Date(e.createdAt), now)}</span>
          </>
        );
        return href ? (
          <Link key={e.id} href={href} className="flex items-center justify-between gap-2 text-sm hover:text-brass">
            {text}
          </Link>
        ) : (
          <div key={e.id} className="flex items-center justify-between gap-2 text-sm">
            {text}
          </div>
        );
      })}
    </div>
  );
}
