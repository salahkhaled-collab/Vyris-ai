"use client";

// Switch between the workspaces you belong to, or start a new one (ADR 0001).
// Built only from the classes the sidebar already uses, so the look is unchanged.

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUser, type WorkspaceMode } from "@/lib/user-context";

interface WorkspaceRow {
  id: string;
  name: string;
  mode: WorkspaceMode;
  isTeam: boolean;
}

const modeLabel: Record<WorkspaceMode, string> = { WORK: "Work", STUDENT: "Student" };

function describe(w: { mode: WorkspaceMode; isTeam: boolean }): string {
  return `${modeLabel[w.mode]} · ${w.isTeam ? "Team" : "Personal"}`;
}

export function WorkspaceSwitcher({ className }: { className?: string }) {
  const { workspace } = useUser();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<WorkspaceRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<WorkspaceMode>("WORK");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Close on Escape or a click/tap outside, like other menus.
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

  async function toggle() {
    const next = !open;
    setOpen(next);
    setError(null);
    if (next && !list) {
      try {
        const res = await fetch("/api/workspaces");
        const data = await res.json();
        if (!res.ok) throw new Error(data.message ?? "Couldn't load your workspaces.");
        setList(data.workspaces ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't load your workspaces.");
      }
    }
  }

  /** Every page loads its data for the open workspace, so start fresh after a change. */
  function reopenApp() {
    window.location.assign("/dashboard");
  }

  async function switchTo(id: string) {
    if (id === workspace?.id || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/workspaces/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? "Couldn't switch workspace.");
      reopenApp();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't switch workspace.");
      setBusy(false);
    }
  }

  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? "Couldn't create the workspace.");
      reopenApp();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the workspace.");
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className={className}>
      <button
        onClick={() => void toggle()}
        aria-expanded={open}
        className="w-full flex items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-black/[0.04] transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="text-[13px] truncate" dir="auto">
            {workspace?.name ?? "Workspace"}
          </div>
          {workspace && (
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted">{describe(workspace)}</div>
          )}
        </div>
        {open ? (
          <ChevronDown className="w-4 h-4 text-muted shrink-0" strokeWidth={1.75} />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted shrink-0" strokeWidth={1.75} />
        )}
      </button>

      {open && (
        <div className="mt-1 space-y-0.5">
          {list === null && !error && <div className="px-3 py-2 text-xs text-muted">Loading...</div>}
          {list?.map((w) => {
            const active = w.id === workspace?.id;
            return (
              <button
                key={w.id}
                onClick={() => void switchTo(w.id)}
                disabled={busy}
                className={cn(
                  "w-full flex items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors disabled:opacity-60",
                  active ? "bg-brass-soft text-brass font-medium" : "text-muted hover:text-ink-text hover:bg-black/[0.04]"
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate" dir="auto">
                    {w.name}
                  </span>
                  <span className="block text-[10px] uppercase tracking-[0.18em] text-muted font-normal">
                    {describe(w)}
                  </span>
                </span>
                {active && <Check className="w-4 h-4 shrink-0" strokeWidth={1.75} />}
              </button>
            );
          })}

          {!creating ? (
            <button
              onClick={() => setCreating(true)}
              className="w-full flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted hover:text-ink-text hover:bg-black/[0.04] transition-colors"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              New workspace
            </button>
          ) : (
            <div className="px-3 py-2 space-y-2">
              <input
                dir="auto"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void create();
                  if (e.key === "Escape") setCreating(false);
                }}
                maxLength={80}
                placeholder="Workspace name..."
                aria-label="Workspace name"
                className="w-full bg-panel-2 border border-line rounded-lg px-3 py-1.5 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass"
              />
              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Workspace type">
                {(["WORK", "STUDENT"] as WorkspaceMode[]).map((m) => (
                  <button
                    key={m}
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={cn(
                      "text-[11px] px-2.5 py-1 rounded-full",
                      mode === m ? "text-brass bg-brass-soft" : "text-muted hover:bg-black/[0.04]"
                    )}
                  >
                    {modeLabel[m]}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => void create()}
                  disabled={!name.trim() || busy}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
                >
                  Create
                </button>
                <button
                  onClick={() => {
                    setCreating(false);
                    setName("");
                  }}
                  className="text-xs text-muted"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {error && (
            <div className="px-3 py-1 text-xs text-red-500" role="alert">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
