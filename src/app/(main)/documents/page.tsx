"use client";

import { useState } from "react";
import { Topbar } from "@/components/layout/Topbar";
import { DocsList } from "@/components/docs/DocsList";
import { FilesSection } from "@/components/docs/FilesSection";
import { useUser } from "@/lib/user-context";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "docs", label: "Docs" },
  { id: "files", label: "Files" },
] as const;

export default function DocumentsPage() {
  const { workspace } = useUser();
  const student = workspace?.mode === "STUDENT";
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("docs");

  return (
    <>
      <Topbar eyebrow={student ? "Study" : "Intelligence"} title={student ? "Notes" : "Documents"} />

      <main className="flex-1 overflow-y-auto scroll-thin px-6 lg:px-10 py-8 space-y-6">
        <div role="tablist" aria-label="Documents" className="inline-flex gap-1 p-1 rounded-xl bg-panel-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "px-4 py-1.5 rounded-lg text-sm transition-colors",
                tab === t.id ? "bg-panel text-ink-text font-medium" : "text-muted hover:text-ink-text"
              )}
            >
              {t.id === "docs" && student ? "Notes" : t.label}
            </button>
          ))}
        </div>

        {tab === "docs" ? <DocsList student={student} /> : <FilesSection />}
      </main>
    </>
  );
}
