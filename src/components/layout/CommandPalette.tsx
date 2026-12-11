"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Search, FolderKanban, ListChecks, FileText, PenTool, Users, GitBranch, GraduationCap, type LucideIcon } from "lucide-react";
import { navigationFor, settingsItem, NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useUser } from "@/lib/user-context";
import { groupHits, normalizeSearchQuery, type SearchGroup, type SearchHit } from "@/lib/search";

const GROUP_ICONS: Record<SearchGroup, LucideIcon> = {
  Projects: FolderKanban,
  Tasks: ListChecks,
  Docs: FileText,
  Whiteboards: PenTool,
  Contacts: Users,
  Decisions: GitBranch,
  Assignments: GraduationCap,
};

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const { workspaceType, workspace } = useUser();
  const mode = workspace?.mode;

  const allItems: NavItem[] = useMemo(
    () =>
      [...navigationFor(mode).flatMap((g) => g.items), settingsItem].filter(
        (item) => item.href !== "/team" || workspaceType === "TEAM"
      ),
    [workspaceType, mode]
  );

  const results = useMemo(() => {
    if (!query.trim()) return allItems;
    const q = query.toLowerCase();
    return allItems.filter((item) => item.label.toLowerCase().includes(q));
  }, [query, allItems]);

  const groups = useMemo(() => groupHits(hits), [hits]);
  const entries = useMemo(
    () => [...results.map((r) => r.href), ...groups.flatMap((g) => g.hits.map((h) => h.href))],
    [results, groups]
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const q = open ? normalizeSearchQuery(query) : null;
    if (!q) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((d) => {
          if (ctrl.signal.aborted) return;
          setHits(Array.isArray(d.hits) ? d.hits : []);
          setLoading(false);
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          setHits([]);
          setLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, open]);

  function go(href: string) {
    router.push(href);
    setOpen(false);
  }

  function onInputKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, entries.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (entries[activeIndex]) go(entries[activeIndex]);
    }
  }

  if (!open) return null;

  const rowClass = (i: number) =>
    cn(
      "w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-left transition-colors",
      i === activeIndex ? "bg-brass-soft text-brass" : "text-ink-text hover:bg-black/[0.04]"
    );
  let index = results.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4 bg-black/60 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg bg-panel border border-line rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-line">
          <Search className="w-4 h-4 text-muted" strokeWidth={1.75} />
          <input dir="auto"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Jump to a page or search…"
            className="flex-1 bg-transparent text-sm placeholder:text-muted focus:outline-none"
          />
          <kbd className="hidden sm:inline text-[10px] font-mono text-muted px-1.5 py-0.5 rounded border border-line">
            esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto scroll-thin p-2">
          {entries.length === 0 && !loading && (
            <div className="px-4 py-6 text-sm text-muted text-center">No matches</div>
          )}
          {results.map((item, i) => {
            const Icon = item.icon;
            return (
              <button
                key={item.href}
                onClick={() => go(item.href)}
                onMouseEnter={() => setActiveIndex(i)}
                className={rowClass(i)}
              >
                <Icon className="w-4 h-4" strokeWidth={1.75} />
                {item.label}
              </button>
            );
          })}
          {groups.map((g) => {
            const Icon = GROUP_ICONS[g.group];
            return (
              <div key={g.group}>
                <div className="px-3 pt-4 pb-1 text-[10px] uppercase tracking-[0.18em] text-muted">{g.group}</div>
                {g.hits.map((h) => {
                  const i = index++;
                  return (
                    <button
                      key={`${g.group}-${h.id}`}
                      onClick={() => go(h.href)}
                      onMouseEnter={() => setActiveIndex(i)}
                      className={rowClass(i)}
                    >
                      <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span dir="auto" className="truncate">{h.title}</span>
                      {h.sub && <span dir="auto" className="ml-auto truncate text-xs text-muted">{h.sub}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {loading && <div className="px-3 py-2 text-xs text-muted">Searching…</div>}
        </div>
      </div>
    </div>
  );
}
