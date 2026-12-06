"use client";

// "Who did what" in one project: counts of real actions (never time spent),
// plus each person's open tasks. Shown on the Activity page when a project is picked.
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { ContribRow } from "@/lib/contributions";

const RANGES = [
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "all", label: "All time" },
] as const;

const COLS: { key: keyof ContribRow; label: string; title: string }[] = [
  { key: "tasksDone", label: "Done", title: "Tasks completed" },
  { key: "tasksCreated", label: "Added", title: "Tasks added" },
  { key: "docsCreated", label: "Docs", title: "Docs, notes and boards created" },
  { key: "docEdits", label: "Edits", title: "Editing sessions on docs and boards (at most one per 10 minutes)" },
  { key: "comments", label: "Comments", title: "Comments written" },
  { key: "files", label: "Files", title: "Files uploaded" },
];

export function Contributions({ projectId, student }: { projectId: string; student: boolean }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30");
  const [rows, setRows] = useState<ContribRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setRows(null);
    setFailed(false);
    fetch(`/api/projects/${encodeURIComponent(projectId)}/contributions?range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => live && setRows(d.rows ?? []))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [projectId, range]);

  return (
    <div className="p-4 lg:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display text-lg">Who did what</h3>
          <p className="text-xs text-muted">
            {student ? "Each member's share of the group work" : "Each person's contributions"}: real actions only, never time spent.
          </p>
        </div>
        <div role="tablist" aria-label="Period" className="inline-flex gap-1 p-1 rounded-lg bg-panel-2 text-xs">
          {RANGES.map((r) => (
            <button
              key={r.id}
              role="tab"
              aria-selected={range === r.id}
              onClick={() => setRange(r.id)}
              className={cn("px-2.5 py-1 rounded-md", range === r.id ? "bg-panel font-medium" : "text-muted hover:text-ink-text")}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {failed && <p className="text-xs text-red-500">Couldn&apos;t load contributions. Refresh to try again.</p>}
      {!failed && rows === null && <p className="text-xs text-muted">Loading...</p>}
      {rows && rows.length === 0 && <p className="text-xs text-muted">Nothing yet in this period.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-[0.1em] text-muted">
                <th className="text-left font-normal py-1.5 pr-3">Person</th>
                {COLS.map((c) => (
                  <th key={c.key} title={c.title} className="text-right font-normal py-1.5 px-2">
                    {c.label}
                  </th>
                ))}
                <th title="Open tasks assigned to them (late ones in red)" className="text-right font-normal py-1.5 pl-2">
                  Open tasks
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td dir="auto" className="py-2 pr-3 truncate max-w-[12rem]">{r.name}</td>
                  {COLS.map((c) => (
                    <td key={c.key} className={cn("py-2 px-2 text-right tabular-nums", (r[c.key] as number) === 0 && "text-muted")}>
                      {r[c.key]}
                    </td>
                  ))}
                  <td className="py-2 pl-2 text-right tabular-nums">
                    {r.openTasks}
                    {r.overdue > 0 && <span className="text-red-500 text-xs ms-1">({r.overdue} late)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
