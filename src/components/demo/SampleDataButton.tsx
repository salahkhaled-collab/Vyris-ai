"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function SampleDataButton({ className }: { className?: string }) {
  const [state, setState] = useState<{ exists: boolean; active: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/demo", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setState)
      .catch(() => {});
  }, []);

  if (!state || state.active) return null;

  async function start() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/demo", { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      const d = await res?.json().catch(() => null);
      setError(d?.message ?? "Couldn't create the sample data. Try again.");
      return setBusy(false);
    }
    window.location.assign("/review");
  }

  return (
    <div className={cn("flex flex-col items-center gap-1", className)}>
      <button onClick={() => void start()} disabled={busy} className="px-4 py-2 rounded-lg text-sm font-medium border border-line bg-panel-2 disabled:opacity-50">
        {busy ? "Creating sample data…" : state.exists ? "Open the sample data" : "Try with sample data"}
      </button>
      <span className="text-[11px] text-muted">Opens a separate demo workspace. Your real data stays untouched.</span>
      {error && (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      )}
    </div>
  );
}
