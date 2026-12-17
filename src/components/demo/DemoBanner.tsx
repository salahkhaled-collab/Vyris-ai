"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { FlaskConical } from "lucide-react";

export function DemoBanner() {
  const pathname = usePathname();
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/demo", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { active: boolean } | null) => live && setActive(Boolean(d?.active)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pathname]);

  if (!active) return null;

  async function remove() {
    setBusy(true);
    setError(false);
    const res = await fetch("/api/demo", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setError(true);
      return setBusy(false);
    }
    window.location.assign("/dashboard");
  }

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 lg:px-10 py-2 bg-brass-soft text-sm">
      <FlaskConical className="w-4 h-4 text-brass shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 text-xs sm:text-sm">
        <span className="font-medium text-brass">Demo workspace.</span> Sample stores, clients and emails. Nothing here touches your real
        inbox or calendar.
      </span>
      {error && <span className="text-xs text-red-600">Couldn&apos;t delete it. Try again.</span>}
      <button onClick={() => void remove()} disabled={busy} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-brass text-white disabled:opacity-50 whitespace-nowrap">
        {busy ? "Deleting…" : "Delete demo workspace"}
      </button>
    </div>
  );
}
