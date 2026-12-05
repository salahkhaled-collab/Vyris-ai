"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Comments } from "@/components/comments/Comments";
import { Topbar } from "@/components/layout/Topbar";
import { AI_ACTION_EVENT } from "@/components/ai/PendingActions";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { ProjectEmails } from "@/components/projects/ProjectEmails";
import { ProjectDocs } from "@/components/docs/ProjectDocs";
import { ActivityFeed } from "@/components/activity/ActivityFeed";
import { useUser } from "@/lib/user-context";
import { buildAttentionReport, overdueCutoff, type AttentionItem } from "@/lib/attention";
import { nextStep, percentDone } from "@/lib/project-view";
import {
  Plus,
  ChevronDown,
  ChevronRight,
  Trash2,
  Pencil,
  Circle,
  CircleDot,
  CheckCircle2,
  Ban,
  X,
  AlertTriangle,
  Clock,
  CalendarDays,
  Box,
} from "lucide-react";

type ProjectStatus = "ACTIVE" | "PAUSED" | "DONE";
type TaskStatus = "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";

interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  blockedReason: string | null;
  assigneeId: string | null;
}

interface TeamMember {
  id: string;
  name: string | null;
  email: string | null;
}

interface Project {
  id: string;
  title: string;
  description: string | null;
  status: ProjectStatus;
  teamId: string | null;
  tasks: Task[];
  owner: { id: string; name: string | null; image: string | null };
}

const statusLabel: Record<ProjectStatus, string> = {
  ACTIVE: "Active",
  PAUSED: "Paused",
  DONE: "Done",
};

const statusTone: Record<ProjectStatus, string> = {
  ACTIVE: "text-signal bg-signal/[0.12]",
  PAUSED: "text-brass bg-brass-soft",
  DONE: "text-muted bg-panel-2",
};

const taskStatusIcon: Record<TaskStatus, typeof Circle> = {
  TODO: Circle,
  IN_PROGRESS: CircleDot,
  BLOCKED: Ban,
  DONE: CheckCircle2,
};

/** Due dates are stored as midnight UTC, so format them in UTC to show the intended day. */
function formatDue(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

function isTaskOverdue(task: Task, now: Date): boolean {
  if (!task.dueDate || task.status === "DONE" || task.status === "BLOCKED") return false;
  return new Date(task.dueDate).getTime() < overdueCutoff(now).getTime();
}

const ATTENTION_PREVIEW = 5;

function nextTaskStatus(s: TaskStatus): TaskStatus {
  if (s === "TODO") return "IN_PROGRESS";
  if (s === "IN_PROGRESS") return "DONE";
  return "TODO";
}

export default function ProjectsPage() {
  const { workspaceType, workspace } = useUser();
  const student = workspace?.mode === "STUDENT";
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [shareWithTeam, setShareWithTeam] = useState(false);
  const [newTaskInputs, setNewTaskInputs] = useState<Record<string, string>>({});
  const [newTaskDue, setNewTaskDue] = useState<Record<string, string>>({});
  const [blockingTaskId, setBlockingTaskId] = useState<string | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [shareError, setShareError] = useState<string | null>(null);
  const { data: session } = useSession();
  const myId = session?.user?.id ?? null;
  const [assignError, setAssignError] = useState<string | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    fetch("/api/projects")
      .then((res) => res.json())
      .then((data) => setProjects(data.projects ?? []))
      .finally(() => setLoading(false));
  }

  /** Re-read projects without the loading state, e.g. to show tasks an automation just created. */
  function refreshQuietly() {
    fetch("/api/projects")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { projects?: Project[] } | null) => {
        if (data?.projects) setProjects(data.projects);
      })
      .catch(() => {});
  }

  // Team members for the assignee picker. Solo users get none, so no picker shows.
  useEffect(() => {
    fetch("/api/team/members")
      .then((r) => (r.ok ? r.json() : { members: [] }))
      .then((d: { members?: TeamMember[] }) => setMembers(Array.isArray(d.members) ? d.members : []))
      .catch(() => setMembers([]));
  }, []);

  useEffect(load, []);

  // "2D view" from a project space links here as #project-<id>: open that project.
  useEffect(() => {
    const m = window.location.hash.match(/^#project-(.+)$/);
    if (!m || loading) return;
    const id = decodeURIComponent(m[1]);
    if (projects.some((p) => p.id === id)) openProject(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Show projects and tasks the assistant created as soon as they're approved.
  useEffect(() => {
    const onAction = () => refreshQuietly();
    window.addEventListener(AI_ACTION_EVENT, onAction);
    return () => window.removeEventListener(AI_ACTION_EVENT, onAction);
  }, []);

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function createProject() {
    if (!newTitle.trim()) return;
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newTitle.trim(),
        description: newDescription.trim() || undefined,
        shareWithTeam,
      }),
    });
    if (res.ok) {
      const project = await res.json();
      setProjects((prev) => [project, ...prev]);
      setNewTitle("");
      setNewDescription("");
      setShareWithTeam(false);
      setCreating(false);
      setExpanded((prev) => new Set(prev).add(project.id));
    }
  }

  async function setProjectSharing(id: string, share: boolean) {
    const previous = projects;
    setShareError(null);
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, teamId: share ? "pending" : null } : p)));
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareWithTeam: share }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Couldn't change sharing.");
      setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, teamId: data.teamId ?? null } : p)));
    } catch (err) {
      setProjects(previous);
      setShareError(err instanceof Error ? err.message : "Couldn't change sharing.");
    }
  }

  async function updateProjectStatus(id: string, status: ProjectStatus) {
    const previous = projects;
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, status } : p)));
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`Status update failed: ${res.status}`);
    } catch (err) {
      setProjects(previous);
      console.error(err);
    }
  }

  function startRename(project: Project) {
    setRenameError(null);
    setRenamingId(project.id);
    setRenameValue(project.title);
  }

  async function renameProject(id: string) {
    const title = renameValue.trim();
    const current = projects.find((p) => p.id === id);
    if (!title || !current) return;
    setRenamingId(null);
    if (title === current.title) return;
    const previous = projects;
    setRenameError(null);
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, title } : p)));
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          res.status === 403 ? "Only the project owner can rename it." : data.message ?? "Couldn't rename the project."
        );
      }
    } catch (err) {
      setProjects(previous);
      setRenameError(err instanceof Error ? err.message : "Couldn't rename the project.");
    }
  }

  async function deleteProject(id: string) {
    const previous = projects;
    setProjects((prev) => prev.filter((p) => p.id !== id));
    try {
      const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
    } catch (err) {
      setProjects(previous);
      console.error(err);
    }
  }

  async function addTask(projectId: string) {
    const title = newTaskInputs[projectId]?.trim();
    if (!title) return;
    const res = await fetch(`/api/projects/${projectId}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, dueDate: newTaskDue[projectId] || undefined }),
    });
    if (res.ok) {
      const task = await res.json();
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, tasks: [...p.tasks, task] } : p))
      );
      setNewTaskInputs((prev) => ({ ...prev, [projectId]: "" }));
      setNewTaskDue((prev) => ({ ...prev, [projectId]: "" }));
    }
  }

  /** Optimistically set a task's status; the server clears blockedReason when leaving BLOCKED. */
  async function setTaskStatus(
    projectId: string,
    taskId: string,
    status: TaskStatus,
    blockedReason: string | null = null
  ) {
    const previous = projects;
    const reason = status === "BLOCKED" ? blockedReason : null;
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, status, blockedReason: reason } : t)),
            }
          : p
      )
    );
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(status === "BLOCKED" ? { status, blockedReason: reason } : { status }),
      });
      if (!res.ok) throw new Error(`Task status update failed: ${res.status}`);
      // Blocking or finishing a task can fire automation rules that create
      // follow-up tasks on the server; pull them in without a loading flash.
      if (status === "BLOCKED" || status === "DONE") refreshQuietly();
    } catch (err) {
      setProjects(previous);
      console.error(err);
    }
  }

  async function assignTask(projectId: string, taskId: string, assigneeId: string | null) {
    const previous = projects;
    setAssignError(null);
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? { ...p, tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, assigneeId } : t)) }
          : p
      )
    );
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId }),
      });
      if (!res.ok) {
        throw new Error(res.status === 403 ? "Only the task owner can reassign it." : "Couldn't assign that task.");
      }
    } catch (err) {
      setProjects(previous);
      setAssignError(err instanceof Error ? err.message : "Couldn't assign that task.");
    }
  }

  function cycleTaskStatus(projectId: string, task: Task) {
    void setTaskStatus(projectId, task.id, nextTaskStatus(task.status));
  }

  function confirmBlocked(projectId: string, taskId: string) {
    void setTaskStatus(projectId, taskId, "BLOCKED", blockReason.trim() || null);
    setBlockingTaskId(null);
    setBlockReason("");
  }

  function openProject(projectId: string) {
    setExpanded((prev) => new Set(prev).add(projectId));
    document.getElementById(`project-${projectId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function deleteTask(projectId: string, taskId: string) {
    const previous = projects;
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId ? { ...p, tasks: p.tasks.filter((t) => t.id !== taskId) } : p
      )
    );
    try {
      const res = await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Task delete failed: ${res.status}`);
    } catch (err) {
      setProjects(previous);
      console.error(err);
    }
  }

  const activeCount = projects.filter((p) => p.status === "ACTIVE").length;

  const attention = useMemo(
    () =>
      buildAttentionReport(
        projects.flatMap((p) => p.tasks.map((t) => ({ ...t, projectId: p.id, projectTitle: p.title }))),
        projects.map((p) => ({
          id: p.id,
          title: p.title,
          status: p.status,
          openTaskCount: p.tasks.filter((t) => t.status !== "DONE").length,
        })),
        new Date()
      ),
    [projects]
  );
  const now = new Date();

  return (
    <>
      <Topbar eyebrow={student ? "Study" : "Operations"} title={student ? "Group projects" : "Projects"} statusText={`${activeCount} active`} />

      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 pt-3 pb-8 lg:py-8 space-y-4 lg:space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="hidden lg:block font-display text-xl">All Projects</h2>
          {!creating && (
            <button
              onClick={() => setCreating(true)}
              className="ml-auto lg:ml-0 flex items-center gap-2 px-4 py-2 rounded-full lg:rounded-lg text-sm font-medium bg-brass text-white"
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
              {student ? "New group project" : "New project"}
            </button>
          )}
        </div>

        {creating && (
          <Panel className="p-5">
            <input dir="auto"
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createProject()}
              placeholder="Project title..."
              className="w-full bg-panel-2 border border-line rounded-lg px-4 py-2.5 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass mb-3"
            />
            <textarea dir="auto"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Description (optional)..."
              rows={2}
              className="w-full bg-panel-2 border border-line rounded-lg px-4 py-2.5 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass mb-3 resize-none"
            />
            <div className="flex items-center justify-between">
              {workspaceType === "TEAM" ? (
                <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shareWithTeam}
                    onChange={(e) => setShareWithTeam(e.target.checked)}
                    className="accent-brass"
                  />
                  Share with team
                </label>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setCreating(false);
                    setNewTitle("");
                    setNewDescription("");
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs text-muted"
                >
                  Cancel
                </button>
                <button
                  onClick={createProject}
                  disabled={!newTitle.trim()}
                  className="px-4 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
                >
                  Create
                </button>
              </div>
            </div>
          </Panel>
        )}

        {loading && <div className="text-sm text-muted py-8 text-center">Loading projects...</div>}

        {!loading && projects.length === 0 && !creating && (
          <Panel className="p-10 text-center">
            <div className="text-sm font-medium mb-1">{student ? "No group projects yet" : "No projects yet"}</div>
            <div className="text-xs text-muted">Create your first project to start tracking tasks.</div>
          </Panel>
        )}

        {shareError && (
          <div className="text-sm text-red-500" role="alert">
            {shareError}
          </div>
        )}

        {assignError && (
          <div className="text-sm text-red-500" role="alert">
            {assignError}
          </div>
        )}

        {renameError && (
          <div className="text-sm text-red-500" role="alert">
            {renameError}
          </div>
        )}

        {!loading && attention.total > 0 && (
          <div className="md:hidden grid grid-cols-3 gap-2.5" aria-label="Needs attention">
            {(
              [
                ["Blocked", attention.blocked, AlertTriangle, true],
                ["Overdue", attention.overdue, Clock, true],
                ["Due soon", attention.dueSoon, CalendarDays, false],
              ] as const
            ).map(([label, items, Icon, warn]) => (
              <button
                key={label}
                onClick={() => items[0] && openProject(items[0].projectId)}
                disabled={items.length === 0}
                className={cn(
                  "rounded-2xl p-3 text-left space-y-1",
                  warn && items.length > 0 ? "bg-[#f6e9dc]" : "bg-panel border border-line"
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Icon className={cn("w-4 h-4", warn && items.length > 0 ? "text-[#a4561b]" : "text-muted")} strokeWidth={1.75} />
                  <span className="font-display text-[22px] leading-7">{items.length}</span>
                </span>
                <span className="block text-xs text-muted">{label}</span>
              </button>
            ))}
          </div>
        )}

        {!loading && attention.total > 0 && (
          <Panel className="hidden md:block p-5">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-brass" strokeWidth={1.75} />
              <h3 className="text-sm font-medium">Needs attention</h3>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <AttentionGroup
                label="Blocked"
                items={attention.blocked}
                detail={(i) => i.blockedReason || "No reason given"}
                onOpen={openProject}
              />
              <AttentionGroup
                label="Overdue"
                items={attention.overdue}
                detail={(i) => `${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} overdue`}
                onOpen={openProject}
              />
              <AttentionGroup
                label="Due soon"
                items={attention.dueSoon}
                detail={(i) => (i.dueDate ? `Due ${formatDue(i.dueDate)}` : "")}
                onOpen={openProject}
              />
            </div>
            {attention.idleProjects.length > 0 && (
              <p className="text-xs text-muted mt-4">
                No open tasks in:{" "}
                {attention.idleProjects.map((p, i) => (
                  <span key={p.id}>
                    {i > 0 && ", "}
                    <button onClick={() => openProject(p.id)} className="text-ink-text hover:underline">
                      {p.title}
                    </button>
                  </span>
                ))}
              </p>
            )}
          </Panel>
        )}

        <div className="space-y-3">
          {projects.map((project) => {
            const isOpen = expanded.has(project.id);
            const doneCount = project.tasks.filter((t) => t.status === "DONE").length;
            return (
              <Panel key={project.id} className="overflow-hidden scroll-mt-4" id={`project-${project.id}`}>
                <button
                  onClick={() => toggleExpanded(project.id)}
                  className="w-full flex items-center gap-3 px-5 py-4 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 text-muted shrink-0" strokeWidth={1.75} />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-muted shrink-0" strokeWidth={1.75} />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-semibold text-[17px] lg:font-sans lg:font-medium lg:text-sm" dir="auto">
                      {project.title}
                    </div>
                    {project.description && (
                      <div className="text-xs text-muted mt-0.5 line-clamp-1">
                        {project.description}
                      </div>
                    )}
                    {(() => {
                      const step = nextStep(project.tasks, now);
                      return step ? (
                        <div dir="auto" className={cn("text-xs mt-1 line-clamp-1", step.tone === "warn" ? "text-[#a4561b]" : "text-muted")}>
                          {step.text}
                        </div>
                      ) : null;
                    })()}
                    {project.tasks.length > 0 && (
                      <div className="flex items-center gap-2.5 mt-2">
                        <div className="flex-1 h-1.5 rounded-full bg-panel-2 overflow-hidden" aria-hidden>
                          <div className="h-full rounded-full bg-brass" style={{ width: `${percentDone(project.tasks)}%` }} />
                        </div>
                        <span className="text-xs text-muted whitespace-nowrap">
                          {doneCount} of {project.tasks.length} done
                        </span>
                      </div>
                    )}
                    <div className="text-xs text-muted mt-0.5">
                      {project.tasks.length === 0 && "No tasks"}
                      {project.teamId && `${project.tasks.length === 0 ? " · " : ""}Shared with team`}
                    </div>
                  </div>
                  <span
                    className={cn(
                      "text-xs px-2.5 py-1 rounded-full whitespace-nowrap shrink-0",
                      statusTone[project.status]
                    )}
                  >
                    {statusLabel[project.status]}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-line">
                    {/* Phones: status on one line, actions on the next. sm and up: one line. */}
                    <div className="px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-muted mr-1">Status:</span>
                        {(["ACTIVE", "PAUSED", "DONE"] as ProjectStatus[]).map((s) => (
                          <button
                            key={s}
                            onClick={() => updateProjectStatus(project.id, s)}
                            className={cn(
                              "text-[11px] px-2.5 py-1 rounded-full whitespace-nowrap",
                              project.status === s ? statusTone[s] : "text-muted hover:bg-black/[0.04]"
                            )}
                          >
                            {statusLabel[s]}
                          </button>
                        ))}
                      </div>
                      <div className="flex w-full sm:w-auto sm:ml-auto items-center gap-4">
                        {members.length > 1 && project.owner.id === myId && (
                          <button
                            onClick={() => void setProjectSharing(project.id, !project.teamId)}
                            className="text-[11px] text-brass hover:underline whitespace-nowrap"
                          >
                            {project.teamId ? "Make private" : "Share with team"}
                          </button>
                        )}
                        {/* View switch: List is this inline view; Board and Calendar open the Tasks page for this project. */}
                        <nav aria-label="Project view" className="flex items-center gap-0.5 rounded-full bg-panel-2 p-0.5">
                          <span aria-current="page" className="text-[11px] px-2.5 py-0.5 rounded-full bg-panel text-ink-text">
                            List
                          </span>
                          {(
                            [
                              ["Board", `/tasks?projectId=${project.id}&view=board`],
                              ["Calendar", `/tasks?projectId=${project.id}&view=calendar`],
                            ] as const
                          ).map(([label, href]) => (
                            <Link key={label} href={href} className="text-[11px] px-2.5 py-0.5 rounded-full text-muted hover:text-ink-text">
                              {label}
                            </Link>
                          ))}
                          <Link
                            href={`/projects/${project.id}/space`}
                            className="flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full text-brass hover:underline whitespace-nowrap"
                          >
                            <Box className="w-3.5 h-3.5" strokeWidth={1.75} />
                            3D
                          </Link>
                        </nav>
                        {project.owner.id === myId && (
                          <button
                            onClick={() => startRename(project)}
                            className="flex items-center gap-1 text-[11px] text-muted hover:text-ink-text transition-colors whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                            Rename
                          </button>
                        )}
                        <button
                          onClick={() => deleteProject(project.id)}
                          className="flex items-center gap-1 text-[11px] text-muted hover:text-signal/80 transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          Delete project
                        </button>
                      </div>
                    </div>

                    {renamingId === project.id && (
                      <div className="px-5 py-3 flex items-center gap-2 border-b border-line">
                        <input
                          dir="auto"
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void renameProject(project.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          maxLength={200}
                          aria-label="Project name"
                          placeholder="Project name..."
                          className="flex-1 min-w-0 bg-panel-2 border border-line rounded-lg px-3 py-1.5 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass"
                        />
                        <button
                          onClick={() => void renameProject(project.id)}
                          disabled={!renameValue.trim()}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button onClick={() => setRenamingId(null)} className="text-xs text-muted">
                          Cancel
                        </button>
                      </div>
                    )}

                    <div className="divide-y divide-line">
                      {project.tasks.map((task) => {
                        const Icon = taskStatusIcon[task.status];
                        const overdue = isTaskOverdue(task, now);
                        return (
                          <div key={task.id} className="px-5 py-3">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <button onClick={() => cycleTaskStatus(project.id, task)}>
                              <Icon
                                className={cn(
                                  "w-4 h-4",
                                  task.status === "DONE" ? "text-signal" : "text-muted"
                                )}
                                strokeWidth={1.75}
                              />
                            </button>
                            <span
                              dir="auto"
                              className={cn(
                                "flex-1 min-w-[12rem] text-sm break-words",
                                task.status === "DONE" && "text-muted line-through"
                              )}
                            >
                              {task.title}
                            </span>
                            {/* Wraps under the title on phones when there isn't room beside it. */}
                            <div className="flex items-center gap-3 ml-auto">
                            {members.length > 1 && (
                              <select
                                value={task.assigneeId ?? ""}
                                onChange={(e) => void assignTask(project.id, task.id, e.target.value || null)}
                                aria-label="Assign task"
                                className={cn(
                                  "max-w-[9rem] truncate bg-transparent text-[11px] rounded-md px-1.5 py-1 border border-transparent hover:border-line focus:outline-none focus:ring-1 focus:ring-brass",
                                  task.assigneeId ? "text-ink-text" : "text-muted"
                                )}
                              >
                                <option value="">Unassigned</option>
                                {members.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name || m.email || "Unnamed"}
                                  </option>
                                ))}
                              </select>
                            )}
                            {task.dueDate && task.status !== "DONE" && (
                              <span
                                className={cn(
                                  "text-[11px] whitespace-nowrap",
                                  overdue ? "text-red-500 font-medium" : "text-muted"
                                )}
                              >
                                {overdue ? "Overdue · " : ""}
                                {formatDue(task.dueDate)}
                              </span>
                            )}
                            {task.status === "BLOCKED" ? (
                              <button
                                onClick={() => void setTaskStatus(project.id, task.id, "IN_PROGRESS")}
                                className="text-[11px] text-brass hover:underline whitespace-nowrap"
                              >
                                Unblock
                              </button>
                            ) : (
                              task.status !== "DONE" && (
                                <button
                                  onClick={() => {
                                    setBlockingTaskId(task.id);
                                    setBlockReason("");
                                  }}
                                  className="text-muted hover:text-ink-text transition-colors"
                                  aria-label="Mark blocked"
                                  title="Mark blocked"
                                >
                                  <Ban className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </button>
                              )
                            )}
                            <button
                              onClick={() => deleteTask(project.id, task.id)}
                              className="text-muted hover:text-signal/80 transition-colors"
                              aria-label="Delete task"
                            >
                              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </button>
                            </div>
                          </div>
                          {task.status === "BLOCKED" && (
                            <div className="text-xs text-muted mt-1 ml-7">
                              Blocked: {task.blockedReason || "no reason given"}
                            </div>
                          )}
                          {blockingTaskId === task.id && (
                            <div className="flex items-center gap-2 mt-2 ml-7">
                              <input dir="auto"
                                autoFocus
                                value={blockReason}
                                onChange={(e) => setBlockReason(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") confirmBlocked(project.id, task.id);
                                  if (e.key === "Escape") setBlockingTaskId(null);
                                }}
                                maxLength={500}
                                placeholder="What is it waiting on?"
                                className="flex-1 bg-panel-2 border border-line rounded-lg px-3 py-1.5 text-xs placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass"
                              />
                              <button
                                onClick={() => confirmBlocked(project.id, task.id)}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white"
                              >
                                Mark blocked
                              </button>
                              <button
                                onClick={() => setBlockingTaskId(null)}
                                className="text-xs text-muted"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="px-5 py-3 flex items-center gap-2">
                      <input dir="auto"
                        value={newTaskInputs[project.id] ?? ""}
                        onChange={(e) =>
                          setNewTaskInputs((prev) => ({ ...prev, [project.id]: e.target.value }))
                        }
                        onKeyDown={(e) => e.key === "Enter" && addTask(project.id)}
                        placeholder="Add a task..."
                        className="flex-1 min-w-0 bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass"
                      />
                      <input
                        type="date"
                        value={newTaskDue[project.id] ?? ""}
                        onChange={(e) =>
                          setNewTaskDue((prev) => ({ ...prev, [project.id]: e.target.value }))
                        }
                        aria-label="Due date (optional)"
                        className="w-[8.5rem] sm:w-auto shrink-0 bg-panel-2 border border-line rounded-lg px-2 py-2 text-xs text-muted focus:outline-none focus:ring-1 focus:ring-brass"
                      />
                      <button
                        onClick={() => addTask(project.id)}
                        className="shrink-0 p-2 rounded-lg bg-panel-2"
                        aria-label="Add task"
                      >
                        <Plus className="w-4 h-4" strokeWidth={2} />
                      </button>
                    </div>
                    <ProjectEmails projectId={project.id} myId={myId} isOwner={project.owner.id === myId} />
                    <ProjectDocs projectId={project.id} />
                    <div className="px-5 py-3 border-t border-line">
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-[11px] uppercase tracking-[0.14em] text-muted">Recent activity</h4>
                        <Link href={`/activity?projectId=${project.id}`} className="text-[11px] text-brass hover:underline">
                          All activity
                        </Link>
                      </div>
                      <ActivityFeed projectId={project.id} compact limit={5} />
                    </div>
                    <div className="mt-4">
                      <div className="text-xs font-medium mb-2">Discussion</div>
                      <Comments targetKind="PROJECT" targetId={project.id} />
                    </div>
                  </div>
                )}
              </Panel>
            );
          })}
        </div>
      </main>
    </>
  );
}
function AttentionGroup({
  label,
  items,
  detail,
  onOpen,
}: {
  label: string;
  items: AttentionItem[];
  detail: (item: AttentionItem) => string;
  onOpen: (projectId: string) => void;
}) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-[0.14em] text-muted mb-2">
        {label} · {items.length}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted">Nothing here.</p>
      ) : (
        <ul className="space-y-2">
          {items.slice(0, ATTENTION_PREVIEW).map((item) => (
            <li key={item.taskId}>
              <button onClick={() => onOpen(item.projectId)} className="text-left w-full group">
                <div className="text-sm truncate group-hover:underline">{item.title}</div>
                <div className="text-xs text-muted truncate">
                  {item.projectTitle} · {detail(item)}
                </div>
              </button>
            </li>
          ))}
          {items.length > ATTENTION_PREVIEW && (
            <li className="text-xs text-muted">and {items.length - ATTENTION_PREVIEW} more</li>
          )}
        </ul>
      )}
    </div>
  );
}
