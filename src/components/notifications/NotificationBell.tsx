"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { relativeTime } from "@/lib/activity-format";

interface Item {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const POLL_MS = 60_000;

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { items: Item[]; unread: number };
      setItems(data.items);
      setUnread(data.unread);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  async function markRead(body: { ids?: string[]; all?: true }) {
    const now = new Date().toISOString();
    setItems((list) => list?.map((n) => (body.all || body.ids?.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n)) ?? null);
    setUnread((u) => (body.all ? 0 : Math.max(0, u - (body.ids?.length ?? 0))));
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
  }

  function openItem(n: Item) {
    if (!n.readAt) void markRead({ ids: [n.id] });
    setOpen(false);
    if (n.link) router.push(n.link);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o);
          if (!open) void load();
        }}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative flex items-center p-2.5 md:p-2 rounded-full bg-panel border border-line md:border-0 md:bg-panel-2 text-sm text-muted hover:text-ink-text transition-colors"
      >
        <Bell className="w-4 h-4 md:w-3.5 md:h-3.5" strokeWidth={1.75} />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-brass text-white text-[10px] font-medium leading-[18px] text-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-4 top-16 md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-2 md:w-[22rem] z-50 bg-panel border border-line rounded-xl py-1 shadow-lg">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <div className="text-[11px] uppercase tracking-[0.18em] text-muted">Notifications</div>
            {unread > 0 && (
              <button onClick={() => void markRead({ all: true })} className="text-xs text-muted hover:text-ink-text">
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items === null && !error && <div className="px-3 py-2 text-xs text-muted">Loading…</div>}
            {error && items === null && <div className="px-3 py-2 text-xs text-red-600">Couldn&apos;t load notifications.</div>}
            {items?.length === 0 && <div className="px-3 py-3 text-sm text-muted">Nothing new. Mentions, assigned tasks and email suggestions show up here.</div>}
            {items?.map((n) => (
              <button
                key={n.id}
                onClick={() => openItem(n)}
                className={cn("w-full text-left flex gap-2 px-3 py-2 hover:bg-black/[0.04] transition-colors", !n.readAt && "font-medium")}
              >
                <span className={cn("mt-1.5 w-1.5 h-1.5 rounded-full shrink-0", n.readAt ? "bg-transparent" : "bg-brass")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm truncate" dir="auto">{n.title}</span>
                  <span className="block text-xs text-muted font-normal line-clamp-2 break-words" dir="auto">{n.body}</span>
                  <span className="block text-[11px] text-muted font-normal mt-0.5">{relativeTime(new Date(n.createdAt))}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
