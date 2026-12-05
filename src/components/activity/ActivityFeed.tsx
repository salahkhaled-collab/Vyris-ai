"use client";

// The activity feed (ADR 0003): used full-size on /activity and compact inside
// an expanded project. Refreshes every 15 s while the tab is visible.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  eventHref,
  eventSentence,
  groupByDay,
  initials,
  relativeTime,
  actorName,
  type FeedEvent,
} from "@/lib/activity-format";

const REFRESH_MS = 15_000;

function feedUrl(projectId: string | undefined, limit: number, before?: string) {
  const q = new URLSearchParams({ limit: String(limit) });
  if (projectId) q.set("projectId", projectId);
  if (before) q.set("before", before);
  return `/api/feed?${q}`;
}

/** Newest first, no duplicates (a refresh overlaps what is already loaded). */
function merge(a: FeedEvent[], b: FeedEvent[]): FeedEvent[] {
  const byId = new Map<string, FeedEvent>();
  for (const e of [...a, ...b]) if (!byId.has(e.id)) byId.set(e.id, e);
  return Array.from(byId.values()).sort((x, y) => +new Date(y.createdAt) - +new Date(x.createdAt));
}

export function ActivityFeed({ projectId, limit = 30, compact = false }: { projectId?: string; limit?: number; compact?: boolean }) {
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const fetchPage = useCallback(
    async (before?: string) => {
      const res = await fetch(feedUrl(projectId, limit, before));
      if (!res.ok) throw new Error("Couldn't load activity.");
      return (await res.json()) as { events: FeedEvent[]; nextBefore: string | null };
    },
    [projectId, limit]
  );

  // First page, then a quiet refresh every 15 s while the tab is visible.
  useEffect(() => {
    let alive = true;
    setEvents([]);
    setNextBefore(null);
    setLoading(true);
    setError(null);
    fetchPage()
      .then((d) => {
        if (!alive) return;
        setEvents(d.events);
        setNextBefore(d.nextBefore);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));

    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      setNow(new Date());
      fetchPage()
        .then((d) => alive && setEvents((cur) => merge(d.events, cur)))
        .catch(() => {});
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [fetchPage]);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    try {
      const d = await fetchPage(nextBefore);
      setEvents((cur) => merge(cur, d.events));
      setNextBefore(d.nextBefore);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load activity.");
    } finally {
      setLoadingMore(false);
    }
  }

  if (loading) return <div className={cn("text-muted", compact ? "text-xs" : "text-sm py-8 text-center")}>Loading activity...</div>;
  if (error && events.length === 0)
    return (
      <div className="text-sm text-red-500" role="alert">
        {error}
      </div>
    );
  if (events.length === 0)
    return compact ? (
      <p className="text-xs text-muted">No activity yet.</p>
    ) : (
      <div className="p-10 text-center">
        <div className="text-sm font-medium mb-1">No activity yet</div>
        <div className="text-xs text-muted">Creating projects, finishing tasks and uploading files will show up here.</div>
      </div>
    );

  const rows = (list: FeedEvent[]) => (
    <ul className={cn(compact ? "space-y-2" : "divide-y divide-line")}>
      {list.map((e) => {
        const href = eventHref(e);
        const sentence = eventSentence(e);
        return (
          <li key={e.id} className={cn("flex items-start gap-3", !compact && "px-5 py-3")}>
            <span
              aria-hidden
              title={actorName(e)}
              className={cn(
                "shrink-0 rounded-full bg-brass-soft text-brass font-medium flex items-center justify-center",
                compact ? "w-6 h-6 text-[10px]" : "w-8 h-8 text-xs"
              )}
            >
              {initials(e.actor?.name)}
            </span>
            <div className="flex-1 min-w-0">
              <div dir="auto" className={cn("break-words", compact ? "text-xs" : "text-sm")}>
                {href ? (
                  <Link href={href} className="hover:underline">
                    {sentence}
                  </Link>
                ) : (
                  sentence
                )}
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                {!compact && e.project && e.targetKind !== "PROJECT" && (
                  <>
                    <Link href={`/projects#project-${e.project.id}`} className="text-brass hover:underline">
                      {e.project.title}
                    </Link>
                    {" · "}
                  </>
                )}
                <time dateTime={new Date(e.createdAt).toISOString()} title={new Date(e.createdAt).toLocaleString()}>
                  {relativeTime(new Date(e.createdAt), now)}
                </time>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );

  if (compact) return rows(events);

  return (
    <div>
      {groupByDay(events, now).map((g) => (
        <section key={g.label}>
          <h3 className="px-5 pt-4 pb-1 text-[11px] uppercase tracking-[0.14em] text-muted">{g.label}</h3>
          {rows(g.events)}
        </section>
      ))}
      {error && (
        <div className="px-5 py-2 text-sm text-red-500" role="alert">
          {error}
        </div>
      )}
      {nextBefore && (
        <div className="px-5 py-4 border-t border-line text-center">
          <button
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-panel-2 border border-line disabled:opacity-50"
          >
            {loadingMore ? "Loading..." : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}
