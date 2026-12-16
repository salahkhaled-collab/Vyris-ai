"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { usePathname } from "next/navigation";
import { navigationFor, settingsItem, toggleGroup, isGroupOpen } from "@/lib/navigation";
import { VyrisMark } from "@/components/ui/VyrisMark";
import { cn } from "@/lib/utils";
import { useSession, signIn, signOut } from "next-auth/react";
import { FeedbackButton } from "@/components/layout/FeedbackButton";
import { WorkspaceSwitcher } from "@/components/layout/WorkspaceSwitcher";
import { useUser, useSignedOut } from "@/lib/user-context";

export function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { workspace, loading } = useUser();
  const signedOut = useSignedOut();
  const navigation = !workspace && loading ? [] : navigationFor(workspace?.mode);
  const [closed, setClosed] = useState<string[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem("vyris.nav.closed") ?? "[]");
      if (Array.isArray(v)) setClosed(v.filter((x) => typeof x === "string"));
    } catch {}
  }, []);
  const [reviewCount, setReviewCount] = useState(0);
  useEffect(() => {
    if (!session?.user || workspace?.mode !== "WORK") return;
    fetch("/api/email-review?count=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setReviewCount(d?.count ?? 0))
      .catch(() => {});
  }, [session?.user, workspace?.mode, workspace?.id, pathname]);
  const [hidden, setHidden] = useState(false);
  useEffect(() => setHidden(localStorage.getItem("vyris.sidebar.hidden") === "1"), []);
  const setSidebarHidden = (h: boolean) => {
    setHidden(h);
    localStorage.setItem("vyris.sidebar.hidden", h ? "1" : "0");
  };
  const toggle = (label: string) =>
    setClosed((c) => {
      const next = toggleGroup(c, label);
      localStorage.setItem("vyris.nav.closed", JSON.stringify(next));
      return next;
    });

  if (hidden)
    return (
      <button
        onClick={() => setSidebarHidden(false)}
        title="Show sidebar"
        aria-label="Show sidebar"
        className="hidden lg:flex fixed top-1/2 -translate-y-1/2 left-0 z-40 w-6 h-12 items-center justify-center rounded-r-lg bg-panel border border-l-0 border-line text-muted hover:text-ink-text shadow-sm"
      >
        <PanelLeftOpen className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>
    );

  return (
    <aside className="hidden lg:flex w-64 flex-col bg-panel border-r border-line">
      <div className="px-6 py-6 flex items-center gap-3">
        <VyrisMark size="md" />
        <div className="flex-1 min-w-0">
          <div className="font-display text-lg tracking-wide">Vyris</div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted">
            {workspace?.mode === "STUDENT" ? "Study assistant" : "Chief of Staff"}
          </div>
        </div>
        <button
          onClick={() => setSidebarHidden(true)}
          title="Hide sidebar"
          aria-label="Hide sidebar"
          className="p-1 -mr-2 rounded-md text-muted hover:text-ink-text hover:bg-black/[0.04]"
        >
          <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {session?.user && <WorkspaceSwitcher className="px-3 pb-2 border-b border-line" />}

      <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto scroll-thin">
        {navigation.map((group) => {
          if (group.items.length === 0) return null;
          const open = isGroupOpen(closed, group, pathname);
          return (
            <div key={group.label}>
              <button
                onClick={() => toggle(group.label)}
                aria-expanded={open}
                className="w-full flex items-center justify-between px-3 pt-4 pb-1 text-[10px] uppercase tracking-[0.18em] text-muted hover:text-ink-text"
              >
                {group.label}
                <ChevronDown className={cn("w-3 h-3 transition-transform", !open && "-rotate-90")} strokeWidth={1.75} />
              </button>
              {open && group.items.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                      item.primary && !active && "font-medium",
                      active
                        ? "bg-brass-soft text-brass font-medium"
                        : "text-muted hover:text-ink-text hover:bg-black/[0.04]"
                    )}
                  >
                    <Icon className="w-4 h-4" strokeWidth={1.75} />
                    {item.label}
                    {item.href === "/review" && reviewCount > 0 && (
                      <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-brass-soft text-brass">{reviewCount}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="px-3 py-4 border-t border-line">
        <FeedbackButton className="w-full flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted hover:text-ink-text hover:bg-black/[0.04] transition-colors" />
        <Link
          href={settingsItem.href}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
            pathname === settingsItem.href
              ? "bg-brass-soft text-brass font-medium"
              : "text-muted hover:text-ink-text hover:bg-black/[0.04]"
          )}
        >
          <settingsItem.icon className="w-4 h-4" strokeWidth={1.75} />
          {settingsItem.label}
        </Link>
        {session?.user ? (
          <div className="flex items-center gap-3 px-3 py-2 mt-1">
            {session.user.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.user.image} alt="" className="w-7 h-7 rounded-full" />
            ) : (
              <div className="w-7 h-7 rounded-full bg-brass-soft" />
            )}
            <div className="text-sm min-w-0 flex-1">
              <div className="text-[13px] truncate">{session.user.name ?? "Account"}</div>
            </div>
            <button
              onClick={() => signOut()}
              className="text-[11px] text-muted hover:text-ink-text transition-colors"
            >
              Sign out
            </button>
          </div>
        ) : !signedOut ? (
          <div className="flex items-center gap-3 px-3 py-2 mt-1" aria-hidden>
            <div className="w-7 h-7 rounded-full bg-brass-soft" />
          </div>
        ) : (
          <div className="flex items-center gap-3 px-3 py-2 mt-1">
            <div className="w-7 h-7 rounded-full bg-brass-soft" />
            <div className="text-sm flex-1">
              <div className="text-[13px]">Not signed in</div>
            </div>
            <button
              onClick={() => signIn("google")}
              className="text-[11px] text-brass hover:underline"
            >
              Sign in
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}