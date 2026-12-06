"use client";

import { useEffect, useState } from "react";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { ActivityFeed } from "@/components/activity/ActivityFeed";
import { Contributions } from "@/components/activity/Contributions";
import { useUser } from "@/lib/user-context";

export default function ActivityPage() {
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const { workspace } = useUser();

  useEffect(() => {
    // ?projectId= preselects a project (read once on mount; no Suspense boundary needed).
    setProjectId(new URLSearchParams(window.location.search).get("projectId") ?? "");
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d: { projects?: { id: string; title: string }[] }) => setProjects(d.projects ?? []))
      .catch(() => setProjects([]));
  }, []);

  return (
    <>
      <Topbar eyebrow="Workspace" title="Activity" />
      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 pt-3 pb-8 lg:py-8 space-y-4 lg:space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="hidden lg:block font-display text-xl">Recent activity</h2>
          <select
            value={projectId ?? ""}
            onChange={(e) => setProjectId(e.target.value)}
            aria-label="Filter by project"
            className="ml-auto max-w-[16rem] truncate bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brass"
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        {projectId && (
          <Panel className="overflow-hidden">
            <Contributions projectId={projectId} student={workspace?.mode === "STUDENT"} />
          </Panel>
        )}
        <Panel className="overflow-hidden">
          {projectId !== null && <ActivityFeed projectId={projectId || undefined} />}
        </Panel>
      </main>
    </>
  );
}
