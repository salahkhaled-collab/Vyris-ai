"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { ErrorState } from "@/components/ui/ErrorState";
import { Comments } from "@/components/comments/Comments";
import { cn } from "@/lib/utils";
import { useUser } from "@/lib/user-context";
import { compareTasks, dueKey, monthGrid, PRIORITY_RANK, type Priority, type SortKey } from "@/lib/task-view";
import { reviewLink } from "@/lib/email-tasks";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ListChecks, Plus, X } from "lucide-react";
import { SampleDataButton } from "@/components/demo/SampleDataButton";

type Status = "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
interface Brief {
  id: string;
  title: string;
  status: Status;
}
interface Task {
  id: string;
  title: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  blockedReason: string | null;
  parentId: string | null;
  ownerId: string;
  assigneeId: string | null;
  project: { id: string; title: string };
  owner: { id: string; name: string | null };
  assignee: { id: string; name: string | null } | null;
  parent: { id: string; title: string } | null;
  subtasks: Brief[];
  subtaskCounts: { total: number; done: number };
  dependsOn: Brief[];
  blocking: Brief[];
  fromEmail: { messageId: string; subject: string; fromName: string; detail: string } | null;
}
interface Member {
  id: string;
  name: string | null;
  email: string | null;
}
type View = "board" | "list" | "calendar";

const STATUSES: Status[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
const STATUS_LABEL: Record<Status, string> = { TODO: "To do", IN_PROGRESS: "In progress", BLOCKED: "Blocked", DONE: "Done" };
const PRIORITIES: Priority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];
const PRIORITY_LABEL: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };
const REFRESH_MS = 15_000;

const input =
  "bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass";
const small =
  "bg-transparent text-[11px] rounded-md px-1.5 py-1 border border-line focus:outline-none focus:ring-1 focus:ring-brass";
const tab = (on: boolean) =>
  cn("px-3 py-1.5 rounded-lg text-xs font-medium", on ? "bg-brass text-white" : "text-muted hover:text-ink-text");

const fmtDue = (d: string) =>
  new Date(`${dueKey(d)}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function PriorityTag({ p }: { p: Priority }) {
  if (p === "MEDIUM") return null;
  return (
    <span
      className={cn(
        "text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded",
        PRIORITY_RANK[p] >= 2 ? "bg-brass-soft text-brass" : "bg-panel-2 text-muted"
      )}
    >
      {PRIORITY_LABEL[p]}
    </span>
  );
}

export default function TasksPage() {
  const { workspace } = useUser();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [view, setView] = useState<View>("board");
  const [mine, setMine] = useState(true);
  const [projectFilter, setProjectFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<"" | Priority>("");
  const [sortKey, setSortKey] = useState<SortKey>("due");
  const [month, setMonth] = useState(() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/tasks${mine ? "?mine=1" : ""}`);
      if (!res.ok) throw new Error();
      setTasks((await res.json()).tasks);
      setLoadFailed(false);
      setError(null);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [mine]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    fetch("/api/team/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMembers(d.members ?? []))
      .catch(() => {});
    const q = new URLSearchParams(window.location.search);
    const pid = q.get("projectId");
    const v = q.get("view");
    if (pid) {
      setMine(false);
      setProjectFilter(pid);
    }
    if (v === "board" || v === "list" || v === "calendar") setView(v);
    const id = q.get("task");
    if (id) {
      setMine(false);
      setOpenId(id);
    }
  }, []);

  function openTask(id: string | null, block = false) {
    setOpenId(id);
    setBlocking(block);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("task", id);
    else url.searchParams.delete("task");
    window.history.replaceState(null, "", url);
  }

  async function patch(id: string, changes: Partial<Pick<Task, "title" | "status" | "priority" | "dueDate" | "assigneeId" | "blockedReason">>) {
    const previous = tasks;
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...changes } : t)));
    const res = await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    }).catch(() => null);
    if (!res?.ok) {
      setTasks(previous);
      setError(res?.status === 403 ? "Only the task owner can reassign it." : "Couldn't save that change.");
    } else setError(null);
    if (changes.status) void load();
  }

  function move(t: Task, status: Status) {
    if (status === t.status) return;
    if (status === "BLOCKED") openTask(t.id, true);
    else void patch(t.id, { status });
  }

  const projects = useMemo(() => {
    const m = new Map<string, string>();
    tasks.forEach((t) => m.set(t.project.id, t.project.title));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [tasks]);

  const shown = useMemo(
    () =>
      tasks.filter(
        (t) => (!projectFilter || t.project.id === projectFilter) && (!priorityFilter || t.priority === priorityFilter)
      ),
    [tasks, projectFilter, priorityFilter]
  );

  const open = tasks.find((t) => t.id === openId) ?? null;

  return (
    <>
      <Topbar eyebrow={workspace?.mode === "STUDENT" ? "Study" : "Work"} title="Tasks" titleIcon={ListChecks} />
      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 pt-3 pb-8 lg:py-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 bg-panel border border-line rounded-xl p-1" role="tablist" aria-label="View">
            {(["board", "list", "calendar"] as View[]).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={tab(view === v)}>
                {v === "board" ? "Board" : v === "list" ? "List" : "Calendar"}
              </button>
            ))}
          </div>
          <div className="flex gap-1 bg-panel border border-line rounded-xl p-1" role="group" aria-label="Whose tasks">
            <button onClick={() => setMine(true)} aria-pressed={mine} className={tab(mine)}>
              My tasks
            </button>
            <button onClick={() => setMine(false)} aria-pressed={!mine} className={tab(!mine)}>
              All visible
            </button>
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Project"
            className={cn(input, "py-1.5 max-w-[14rem] truncate")}
          >
            <option value="">All projects</option>
            {projects.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as "" | Priority)}
            aria-label="Priority"
            className={cn(input, "py-1.5")}
          >
            <option value="">Any priority</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
          <button onClick={() => setAdding((a) => !a)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white">
            <Plus className="w-3.5 h-3.5" strokeWidth={2} /> New task
          </button>
        </div>

        {adding && (
          <NewTaskForm
            onClose={() => setAdding(false)}
            onCreated={() => {
              setAdding(false);
              void load();
            }}
          />
        )}

        {error && (
          <div className="text-sm text-red-600" role="alert">
            {error}
          </div>
        )}
        {!loading && loadFailed && (
          <Panel className="p-10 text-center">
            <ErrorState message="Couldn't load tasks." onRetry={() => void load()} className="text-sm" />
          </Panel>
        )}
        {loading && <div className="text-sm text-muted py-8 text-center">Loading tasks…</div>}
        {!loading && !loadFailed && shown.length === 0 && (
          <Panel className="p-10 text-center">
            <div className="text-sm font-medium mb-1">No tasks here</div>
            <div className="text-xs text-muted">Click New task, approve suggestions in Review, or switch to all visible tasks.</div>
            {tasks.length === 0 && <SampleDataButton className="mt-4" />}
          </Panel>
        )}

        {!loading && shown.length > 0 && view === "board" && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {STATUSES.map((s) => {
              const col = shown.filter((t) => t.status === s);
              return (
                <Panel key={s} className="p-3 space-y-2" aria-label={STATUS_LABEL[s]}>
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-sm font-medium">{STATUS_LABEL[s]}</h2>
                    <span className="text-xs text-muted">{col.length}</span>
                  </div>
                  {col.map((t) => (
                    <TaskCard key={t.id} t={t} onOpen={() => openTask(t.id)} onMove={(st) => move(t, st)} />
                  ))}
                </Panel>
              );
            })}
          </div>
        )}

        {!loading && shown.length > 0 && view === "list" && (
          <Panel className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted border-b border-line">
                  <th className="px-4 py-2 font-medium">Task</th>
                  {(["project", "priority", "due"] as SortKey[]).map((k) => (
                    <th key={k} className="px-4 py-2 font-medium" aria-sort={sortKey === k ? "ascending" : "none"}>
                      <button onClick={() => setSortKey(k)} className={cn("uppercase", sortKey === k && "text-brass")}>
                        {k === "due" ? "Due" : k === "priority" ? "Priority" : "Project"}
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Assignee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...shown].sort((a, b) => compareTasks(sortKey, a, b)).map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2">
                      <button
                        dir="auto"
                        onClick={() => openTask(t.id)}
                        className={cn("text-left hover:underline", t.status === "DONE" && "text-muted line-through")}
                      >
                        {t.title}
                      </button>
                    </td>
                    <td className="px-4 py-2 text-muted" dir="auto">
                      {t.project.title}
                    </td>
                    <td className="px-4 py-2">{PRIORITY_LABEL[t.priority]}</td>
                    <td className="px-4 py-2 text-muted whitespace-nowrap">{t.dueDate ? fmtDue(t.dueDate) : "-"}</td>
                    <td className="px-4 py-2">
                      <StatusSelect t={t} onMove={(st) => move(t, st)} />
                    </td>
                    <td className="px-4 py-2 text-muted">{(t.assignee ?? t.owner).name || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}

        {!loading && shown.length > 0 && view === "calendar" && (
          <Calendar tasks={shown} month={month} setMonth={setMonth} onOpen={(id) => openTask(id)} />
        )}
      </main>

      {openId && (
        <TaskPanel
          key={`${openId}:${open ? "ready" : "missing"}`}
          task={open}
          all={tasks}
          members={members}
          blocking={blocking}
          setBlocking={setBlocking}
          onClose={() => openTask(null)}
          onOpen={(id) => openTask(id)}
          patch={patch}
          reload={load}
          setError={setError}
        />
      )}
    </>
  );
}

function StatusSelect({ t, onMove }: { t: Task; onMove: (s: Status) => void }) {
  return (
    <select
      value={t.status}
      onChange={(e) => onMove(e.target.value as Status)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`Move "${t.title}" to`}
      className={small}
    >
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

function TaskCard({ t, onOpen, onMove }: { t: Task; onOpen: () => void; onMove: (s: Status) => void }) {
  return (
    <div className="bg-panel-2 rounded-xl p-3 space-y-2">
      <button onClick={onOpen} className="block w-full text-left">
        <span dir="auto" className={cn("text-sm break-words", t.status === "DONE" && "text-muted line-through")}>
          {t.title}
        </span>
        <span className="block text-[11px] text-muted mt-0.5" dir="auto">
          {t.project.title}
          {t.parent && ` · subtask of ${t.parent.title}`}
        </span>
      </button>
      {t.status === "BLOCKED" && (
        <div className="text-[11px] text-muted" dir="auto">
          Blocked: {t.blockedReason || "no reason given"}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <PriorityTag p={t.priority} />
        {t.dueDate && <span className="text-[11px] text-muted">{fmtDue(t.dueDate)}</span>}
        {t.subtaskCounts.total > 0 && (
          <span className="text-[11px] text-muted">
            {t.subtaskCounts.done}/{t.subtaskCounts.total} subtasks
          </span>
        )}
        {t.dependsOn.some((d) => d.status !== "DONE") && <span className="text-[11px] text-brass">Waiting</span>}
        <span className="ml-auto">
          <StatusSelect t={t} onMove={onMove} />
        </span>
      </div>
    </div>
  );
}

function Calendar({
  tasks,
  month,
  setMonth,
  onOpen,
}: {
  tasks: Task[];
  month: { y: number; m: number };
  setMonth: (m: { y: number; m: number }) => void;
  onOpen: (id: string) => void;
}) {
  const cells = monthGrid(month.y, month.m);
  const byDay = new Map<string, Task[]>();
  tasks.forEach((t) => {
    const k = dueKey(t.dueDate);
    if (k) byDay.set(k, [...(byDay.get(k) ?? []), t]);
  });
  const undated = tasks.filter((t) => !t.dueDate);
  const today = new Date().toLocaleDateString("en-CA");
  const step = (d: number) => {
    const n = new Date(month.y, month.m + d, 1);
    setMonth({ y: n.getFullYear(), m: n.getMonth() });
  };

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_16rem]">
      <Panel className="p-3">
        <div className="flex items-center justify-between mb-2 px-1">
          <button onClick={() => step(-1)} aria-label="Previous month" className="text-muted hover:text-ink-text">
            <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
          </button>
          <h2 className="font-display text-lg">
            {new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </h2>
          <button onClick={() => step(1)} aria-label="Next month" className="text-muted hover:text-ink-text">
            <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-px text-[11px] text-muted mb-1">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="px-1">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((day, i) => (
            <div
              key={day ?? `pad-${i}`}
              className={cn("min-h-[5.5rem] rounded-lg p-1", day ? "bg-panel-2" : "", day === today && "ring-1 ring-brass")}
            >
              {day && <div className="text-[11px] text-muted px-0.5">{Number(day.slice(8))}</div>}
              {day &&
                (byDay.get(day) ?? []).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => onOpen(t.id)}
                    dir="auto"
                    className={cn(
                      "block w-full text-left text-[11px] truncate rounded px-1 py-0.5 mt-0.5 bg-panel hover:bg-brass-soft",
                      t.status === "DONE" && "text-muted line-through"
                    )}
                  >
                    {t.title}
                  </button>
                ))}
            </div>
          ))}
        </div>
      </Panel>
      <Panel className="p-3 space-y-1 self-start">
        <h2 className="text-sm font-medium px-1 mb-1">No due date</h2>
        {undated.length === 0 && <div className="text-xs text-muted px-1">None.</div>}
        {undated.map((t) => (
          <button
            key={t.id}
            onClick={() => onOpen(t.id)}
            dir="auto"
            className="block w-full text-left text-sm px-1 py-1 rounded hover:bg-panel-2 truncate"
          >
            {t.title}
          </button>
        ))}
      </Panel>
    </div>
  );
}

function TaskPanel({
  task,
  all,
  members,
  blocking,
  setBlocking,
  onClose,
  onOpen,
  patch,
  reload,
  setError,
}: {
  task: Task | null;
  all: Task[];
  members: Member[];
  blocking: boolean;
  setBlocking: (b: boolean) => void;
  onClose: () => void;
  onOpen: (id: string) => void;
  patch: (id: string, c: Partial<Task>) => Promise<void>;
  reload: () => Promise<void>;
  setError: (e: string | null) => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [reason, setReason] = useState("");
  const [newSub, setNewSub] = useState("");
  const [depPick, setDepPick] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function call(url: string, init: RequestInit) {
    const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) setError(data?.message || "Couldn't save that change.");
    else setError(null);
    await reload();
  }

  const shell = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Task details"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full overflow-y-auto scroll-thin bg-panel border-l border-line p-5 space-y-5"
      >
        <div className="flex justify-end">
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink-text" autoFocus>
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </aside>
    </div>
  );

  if (!task) return shell(<div className="text-sm text-muted">This task isn&apos;t available.</div>);

  const sameProject = all.filter(
    (t) => t.project.id === task.project.id && t.id !== task.id && !task.dependsOn.some((d) => d.id === t.id)
  );
  const label = (s: Status) => STATUS_LABEL[s];

  return shell(
    <>
      <div className="space-y-1">
        <div className="text-[11px] uppercase tracking-[0.18em] text-muted" dir="auto">
          {task.project.title}
          {task.parent && (
            <>
              {" · "}
              <button onClick={() => onOpen(task.parent!.id)} className="normal-case tracking-normal text-brass hover:underline">
                subtask of {task.parent.title}
              </button>
            </>
          )}
        </div>
        <input
          dir="auto"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title.trim() !== task.title && void patch(task.id, { title: title.trim() })}
          maxLength={300}
          aria-label="Title"
          className="w-full font-display text-xl bg-transparent focus:outline-none focus:ring-1 focus:ring-brass rounded-lg px-1"
        />
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-muted">Status</span>
          <select
            value={task.status}
            onChange={(e) => {
              const s = e.target.value as Status;
              if (s === "BLOCKED") setBlocking(true);
              else void patch(task.id, { status: s });
            }}
            className={cn(input, "w-full py-1.5")}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted">Priority</span>
          <select
            value={task.priority}
            onChange={(e) => void patch(task.id, { priority: e.target.value as Priority })}
            className={cn(input, "w-full py-1.5")}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted">Due date</span>
          <input
            type="date"
            value={dueKey(task.dueDate) ?? ""}
            onChange={(e) => void patch(task.id, { dueDate: e.target.value || null })}
            className={cn(input, "w-full py-1.5")}
          />
        </label>
        <label className="space-y-1">
          <span className="text-muted">Assignee</span>
          {members.length > 1 ? (
            <select
              value={task.assigneeId ?? ""}
              onChange={(e) => void patch(task.id, { assigneeId: e.target.value || null })}
              className={cn(input, "w-full py-1.5")}
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name || m.email || "Unnamed"}
                </option>
              ))}
            </select>
          ) : (
            <div className="py-1.5">{(task.assignee ?? task.owner).name || "You"}</div>
          )}
        </label>
      </div>

      {task.fromEmail && (
        <section className="space-y-1 text-xs">
          <Link href={reviewLink(task.fromEmail.messageId)} className="text-brass hover:underline" dir="auto">
            From email: {task.fromEmail.subject}
          </Link>
          <p className="text-muted whitespace-pre-wrap line-clamp-6" dir="auto">
            {task.fromEmail.detail}
          </p>
        </section>
      )}

      {task.status === "BLOCKED" && !blocking && (
        <div className="text-xs text-muted" dir="auto">
          Blocked: {task.blockedReason || "no reason given"}
        </div>
      )}
      {blocking && (
        <div className="space-y-2">
          <input
            dir="auto"
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && reason.trim()) {
                void patch(task.id, { status: "BLOCKED", blockedReason: reason.trim() });
                setBlocking(false);
              }
            }}
            maxLength={500}
            placeholder="What is it waiting on?"
            aria-label="Blocked reason"
            className={cn(input, "w-full")}
          />
          <div className="flex gap-2">
            <button
              disabled={!reason.trim()}
              onClick={() => {
                void patch(task.id, { status: "BLOCKED", blockedReason: reason.trim() });
                setBlocking(false);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
            >
              Mark blocked
            </button>
            <button onClick={() => setBlocking(false)} className="text-xs text-muted">
              Cancel
            </button>
          </div>
        </div>
      )}

      {!task.parentId && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">
            Subtasks{" "}
            {task.subtaskCounts.total > 0 && (
              <span className="text-xs text-muted">
                {task.subtaskCounts.done}/{task.subtaskCounts.total}
              </span>
            )}
          </h3>
          {task.subtasks.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-brass"
                checked={s.status === "DONE"}
                onChange={(e) => void call(`/api/tasks/${s.id}`, { method: "PATCH", body: JSON.stringify({ status: e.target.checked ? "DONE" : "TODO" }) })}
              />
              <span dir="auto" className={cn(s.status === "DONE" && "text-muted line-through")}>
                {s.title}
              </span>
            </label>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newSub.trim()) return;
              void call(`/api/projects/${task.project.id}/tasks`, {
                method: "POST",
                body: JSON.stringify({ title: newSub.trim(), parentId: task.id }),
              });
              setNewSub("");
            }}
            className="flex gap-2"
          >
            <input
              dir="auto"
              value={newSub}
              onChange={(e) => setNewSub(e.target.value)}
              maxLength={300}
              placeholder="Add a subtask"
              aria-label="New subtask"
              className={cn(input, "flex-1 py-1.5")}
            />
            <button disabled={!newSub.trim()} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50">
              Add
            </button>
          </form>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Waiting on</h3>
        {task.dependsOn.length === 0 && <div className="text-xs text-muted">Nothing.</div>}
        {task.dependsOn.map((d) => (
          <DepRow
            key={d.id}
            d={d}
            onOpen={() => onOpen(d.id)}
            onRemove={() => void call(`/api/tasks/${task.id}/dependencies?dependsOnId=${d.id}`, { method: "DELETE" })}
          />
        ))}
        {sameProject.length > 0 && (
          <div className="flex gap-2">
            <select value={depPick} onChange={(e) => setDepPick(e.target.value)} aria-label="Task this waits on" className={cn(input, "flex-1 py-1.5")}>
              <option value="">Pick a task in this project</option>
              {sameProject.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <button
              disabled={!depPick}
              onClick={() => {
                void call(`/api/tasks/${task.id}/dependencies`, { method: "POST", body: JSON.stringify({ dependsOnId: depPick }) });
                setDepPick("");
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
            >
              Add
            </button>
          </div>
        )}
        {task.blocking.length > 0 && (
          <>
            <h3 className="text-sm font-medium pt-2">Blocking</h3>
            {task.blocking.map((d) => (
              <DepRow
                key={d.id}
                d={d}
                onOpen={() => onOpen(d.id)}
                onRemove={() => void call(`/api/tasks/${d.id}/dependencies?dependsOnId=${task.id}`, { method: "DELETE" })}
              />
            ))}
          </>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Comments</h3>
        <Comments targetKind="TASK" targetId={task.id} />
      </section>
    </>
  );
}

function DepRow({ d, onOpen, onRemove }: { d: Brief; onOpen: () => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <button dir="auto" onClick={onOpen} className={cn("flex-1 text-left hover:underline", d.status === "DONE" && "text-muted line-through")}>
        {d.title}
      </button>
      <span className="text-[11px] text-muted">{STATUS_LABEL[d.status]}</span>
      <button onClick={onRemove} aria-label={`Remove dependency on ${d.title}`} className="text-muted hover:text-red-500">
        <X className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}

function NewTaskForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState<Priority>("MEDIUM");
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setProjects((d.projects ?? []).filter((p: { status: string }) => p.status === "ACTIVE").map((p: { id: string; title: string }) => ({ id: p.id, title: p.title }))))
      .catch(() => {});
  }, []);

  async function save() {
    if (!title.trim()) return;
    setSaving(true);
    setFailed(null);
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, projectId: projectId || null, dueDate: due || null, priority }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const d = await res?.json().catch(() => null);
      return setFailed(d?.message ?? "Couldn't create the task.");
    }
    onCreated();
  }

  return (
    <Panel className="p-4 space-y-3" aria-label="New task">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">New task</h2>
        <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink-text">
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
      <input
        dir="auto"
        autoFocus
        value={title}
        maxLength={300}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void save()}
        placeholder="What needs doing?"
        aria-label="Task title"
        className={cn(input, "w-full")}
      />
      <div className="grid gap-2 sm:grid-cols-3">
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project" className={cn(input, "py-1.5")}>
          <option value="">Inbox (no project)</option>
          {projects.filter((p) => p.title !== "Inbox").map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" className={cn(input, "py-1.5")} />
        <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} aria-label="Priority" className={cn(input, "py-1.5")}>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      {failed && (
        <div role="alert" className="text-xs text-red-600">
          {failed}
        </div>
      )}
      <div className="flex justify-end">
        <button onClick={() => void save()} disabled={saving || !title.trim()} className="px-4 py-2 rounded-lg text-sm font-medium bg-brass text-white disabled:opacity-50">
          {saving ? "Adding…" : "Add task"}
        </button>
      </div>
    </Panel>
  );
}
