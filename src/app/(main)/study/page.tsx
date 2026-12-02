"use client";

import { useEffect, useState } from "react";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import {
  groupAssignments,
  planWeek,
  DUE_GROUP_LABELS,
  COURSE_NAME_MAX,
  COURSE_CODE_MAX,
  ASSIGNMENT_TITLE_MAX,
  ASSIGNMENT_NOTES_MAX,
  type DueGroup,
} from "@/lib/study";
import { browserZone, dueDate, relativeDue, type StudyAssignment } from "@/components/dashboard/DeadlinesCard";
import { Plus, Trash2, Pencil, ChevronDown, ChevronRight, GraduationCap } from "lucide-react";

interface Course {
  id: string;
  name: string;
  code: string | null;
}

type Filter = "all" | "none" | string;

const input =
  "bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass";
const OPEN_GROUPS: DueGroup[] = ["overdue", "today", "week", "later"];

/** Today at 23:59 as a datetime-local value. */
function tonight(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T23:59`;
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? "Something went wrong. Try again.");
  return data;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

export default function StudyPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [assignments, setAssignments] = useState<StudyAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [showDone, setShowDone] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const [courseName, setCourseName] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCode, setEditCode] = useState("");

  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [due, setDue] = useState(tonight);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [addingCourse, setAddingCourse] = useState(false);

  useEffect(() => {
    Promise.all([send("/api/courses", "GET"), send("/api/assignments", "GET")])
      .then(([c, a]) => {
        setCourses(c.courses ?? []);
        setAssignments(a.assignments ?? []);
      })
      .catch((e) => setError(errText(e)))
      .finally(() => setLoading(false));
  }, []);

  async function addCourse() {
    if (!courseName.trim() || addingCourse) return;
    setAddingCourse(true);
    setError(null);
    try {
      const c: Course = await send("/api/courses", "POST", { name: courseName, code: courseCode.trim() || undefined });
      setCourses((prev) => [...prev, c]);
      setCourseName("");
      setCourseCode("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setAddingCourse(false);
    }
  }

  async function saveCourse(id: string) {
    if (!editName.trim()) return;
    setError(null);
    try {
      const c: Course = await send(`/api/courses/${id}`, "PATCH", { name: editName, code: editCode.trim() || null });
      setCourses((prev) => prev.map((x) => (x.id === id ? { ...x, name: c.name, code: c.code } : x)));
      setAssignments((prev) => prev.map((a) => (a.courseId === id ? { ...a, course: { id, name: c.name, code: c.code } } : a)));
      setEditingId(null);
    } catch (e) {
      setError(errText(e));
    }
  }

  async function deleteCourse(id: string) {
    setConfirmId(null);
    setError(null);
    try {
      await send(`/api/courses/${id}`, "DELETE");
      setCourses((prev) => prev.filter((c) => c.id !== id));
      // The API keeps the assignments; they just lose their course.
      setAssignments((prev) => prev.map((a) => (a.courseId === id ? { ...a, courseId: null, course: null } : a)));
      if (filter === id) setFilter("all");
    } catch (e) {
      setError(errText(e));
    }
  }

  async function addAssignment() {
    if (!title.trim() || !due || saving) return;
    const at = new Date(due);
    if (Number.isNaN(at.getTime())) return setError("Pick a valid due date.");
    setError(null);
    setSaving(true);
    try {
      const a: StudyAssignment = await send("/api/assignments", "POST", {
        title,
        dueAt: at.toISOString(),
        courseId: courseId || undefined,
        notes: notes.trim() || undefined,
      });
      setAssignments((prev) => [...prev, a]);
      setTitle("");
      setNotes("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleDone(a: StudyAssignment) {
    const done = !a.doneAt;
    setError(null);
    setAssignments((prev) => prev.map((x) => (x.id === a.id ? { ...x, doneAt: done ? new Date().toISOString() : null } : x)));
    try {
      const updated: StudyAssignment = await send(`/api/assignments/${a.id}`, "PATCH", { done });
      setAssignments((prev) => prev.map((x) => (x.id === a.id ? updated : x)));
    } catch (e) {
      // Undo only this item, so other changes made meanwhile stay.
      setAssignments((prev) => prev.map((x) => (x.id === a.id ? a : x)));
      setError(errText(e));
    }
  }

  async function deleteAssignment(id: string) {
    setConfirmId(null);
    const removed = assignments.find((a) => a.id === id);
    setError(null);
    setAssignments((prev) => prev.filter((a) => a.id !== id));
    try {
      await send(`/api/assignments/${id}`, "DELETE");
    } catch (e) {
      // Put back only this item.
      if (removed) setAssignments((prev) => (prev.some((a) => a.id === id) ? prev : [...prev, removed]));
      setError(errText(e));
    }
  }

  const visible = assignments.filter((a) =>
    filter === "all" ? true : filter === "none" ? !a.courseId : a.courseId === filter
  );
  const groups = groupAssignments(visible, new Date(), browserZone());
  const openCount = (id: string) => assignments.filter((a) => a.courseId === id && !a.doneAt).length;
  const totalOpen = assignments.filter((a) => !a.doneAt).length;
  const now = new Date();
  const plan = planWeek(assignments, now, browserZone());
  const planned = plan.days.some((d) => d.sessions.length > 0);
  const dayName = (start: Date, i: number) =>
    i === 0 ? "Today" : i === 1 ? "Tomorrow" : start.toLocaleDateString(undefined, { weekday: "long" });

  const confirmButtons = (onYes: () => void) => (
    <span className="flex items-center gap-2 shrink-0">
      <span className="text-[11px] text-muted">Delete?</span>
      <button onClick={onYes} className="text-[11px] font-medium text-red-500 hover:underline">
        Delete
      </button>
      <button onClick={() => setConfirmId(null)} className="text-[11px] text-muted hover:text-ink-text">
        Cancel
      </button>
    </span>
  );

  function row(a: StudyAssignment) {
    const overdue = !a.doneAt && new Date(a.dueAt).getTime() < now.getTime();
    return (
      <div key={a.id} className="px-5 py-3 flex items-start gap-3">
        <input
          type="checkbox"
          checked={Boolean(a.doneAt)}
          onChange={() => void toggleDone(a)}
          aria-label={a.doneAt ? `Mark "${a.title}" not done` : `Mark "${a.title}" done`}
          className="accent-brass mt-1 shrink-0"
        />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span dir="auto" className={cn("text-sm", a.doneAt && "line-through text-muted")}>
              {a.title}
            </span>
            {a.course && (
              <span dir="auto" className="text-[11px] px-2 py-0.5 rounded-full bg-brass-soft text-brass whitespace-nowrap">
                {a.course.code || a.course.name}
              </span>
            )}
          </div>
          <div className={cn("text-xs mt-0.5", overdue ? "text-red-500" : "text-muted")}>
            {a.doneAt ? `Due ${dueDate(a.dueAt)}` : `${relativeDue(a.dueAt, now)} · ${dueDate(a.dueAt)}`}
          </div>
          {a.notes && (
            <div dir="auto" className="text-xs text-muted mt-1 whitespace-pre-line line-clamp-3">
              {a.notes}
            </div>
          )}
        </div>
        {confirmId === a.id ? (
          confirmButtons(() => void deleteAssignment(a.id))
        ) : (
          <button
            onClick={() => setConfirmId(a.id)}
            aria-label={`Delete "${a.title}"`}
            className="p-1 text-muted hover:text-signal/80 transition-colors shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>
    );
  }

  const chip = (value: Filter, label: string) => (
    <button
      key={value}
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      dir="auto"
      className={cn(
        "text-[11px] px-2.5 py-1 rounded-full whitespace-nowrap",
        filter === value ? "bg-brass-soft text-brass" : "text-muted hover:bg-black/[0.04]"
      )}
    >
      {label}
    </button>
  );

  return (
    <>
      <Topbar eyebrow="Study" title="Study" statusText={loading ? undefined : `${totalOpen} open`} />

      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 pt-3 pb-8 lg:py-8 space-y-4 lg:space-y-6">
        {error && (
          <div className="text-sm text-red-500" role="alert">
            {error}
          </div>
        )}

        {loading && <div className="text-sm text-muted py-8 text-center">Loading...</div>}

        {!loading && courses.length === 0 && assignments.length === 0 && (
          <Panel className="p-10 text-center">
            <GraduationCap className="w-6 h-6 text-brass mx-auto mb-2" strokeWidth={1.75} />
            <div className="text-sm font-medium mb-1">Nothing here yet</div>
            <div className="text-xs text-muted">Add your courses, then your assignments with their due dates.</div>
          </Panel>
        )}

        {!loading && (
          <div className="grid gap-4 lg:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-start">
            {/* Courses */}
            <Panel className="overflow-hidden">
              <div className="px-5 py-4 border-b border-line">
                <h2 className="font-display text-lg">Courses</h2>
              </div>
              <div className="divide-y divide-line">
                {courses.map((c) =>
                  editingId === c.id ? (
                    <div key={c.id} className="px-5 py-3 space-y-2">
                      <input
                        dir="auto"
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void saveCourse(c.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        maxLength={COURSE_NAME_MAX}
                        aria-label="Course name"
                        className={cn(input, "w-full")}
                      />
                      <div className="flex items-center gap-2">
                        <input
                          dir="auto"
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && void saveCourse(c.id)}
                          maxLength={COURSE_CODE_MAX}
                          placeholder="Code (optional)"
                          aria-label="Course code"
                          className={cn(input, "flex-1 min-w-0")}
                        />
                        <button
                          onClick={() => void saveCourse(c.id)}
                          disabled={!editName.trim()}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button onClick={() => setEditingId(null)} className="text-xs text-muted">
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div key={c.id} className="px-5 py-3 flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div dir="auto" className="text-sm truncate">
                          {c.name}
                        </div>
                        <div className="text-xs text-muted">
                          {c.code && <span dir="auto">{c.code} · </span>}
                          {openCount(c.id)} open
                        </div>
                      </div>
                      {confirmId === c.id ? (
                        confirmButtons(() => void deleteCourse(c.id))
                      ) : (
                        <span className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              setEditingId(c.id);
                              setEditName(c.name);
                              setEditCode(c.code ?? "");
                            }}
                            aria-label={`Rename ${c.name}`}
                            className="p-1 text-muted hover:text-ink-text transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            onClick={() => setConfirmId(c.id)}
                            aria-label={`Delete ${c.name}`}
                            className="p-1 text-muted hover:text-signal/80 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </span>
                      )}
                    </div>
                  )
                )}
                {courses.length === 0 && <div className="px-5 py-3 text-xs text-muted">No courses yet.</div>}
              </div>
              <div className="px-5 py-3 border-t border-line flex items-center gap-2">
                <input
                  dir="auto"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void addCourse()}
                  maxLength={COURSE_NAME_MAX}
                  placeholder="Course name..."
                  aria-label="New course name"
                  className={cn(input, "flex-1 min-w-0")}
                />
                <input
                  dir="auto"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void addCourse()}
                  maxLength={COURSE_CODE_MAX}
                  placeholder="Code"
                  aria-label="New course code (optional)"
                  className={cn(input, "w-20")}
                />
                <button
                  onClick={() => void addCourse()}
                  disabled={!courseName.trim() || addingCourse}
                  aria-label="Add course"
                  className="p-2 rounded-lg bg-brass text-white disabled:opacity-50 shrink-0"
                >
                  <Plus className="w-4 h-4" strokeWidth={2} />
                </button>
              </div>
            </Panel>

            {/* Assignments */}
            <div className="space-y-4">
              <Panel className="p-5 space-y-3">
                <h2 className="font-display text-lg">Add an assignment</h2>
                <input
                  dir="auto"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void addAssignment()}
                  maxLength={ASSIGNMENT_TITLE_MAX}
                  placeholder="What's due? e.g. Lab report 3"
                  aria-label="Assignment title"
                  className={cn(input, "w-full")}
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    value={courseId}
                    onChange={(e) => setCourseId(e.target.value)}
                    aria-label="Course"
                    className={cn(input, "flex-1 min-w-[8rem]")}
                  >
                    <option value="">No course</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} · ${c.name}` : c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="datetime-local"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    aria-label="Due date and time"
                    className={cn(input, "flex-1 min-w-[12rem]")}
                  />
                </div>
                <textarea
                  dir="auto"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={ASSIGNMENT_NOTES_MAX}
                  rows={2}
                  placeholder="Notes (optional)..."
                  aria-label="Notes"
                  className={cn(input, "w-full resize-none")}
                />
                <div className="flex justify-end">
                  <button
                    onClick={() => void addAssignment()}
                    disabled={!title.trim() || !due || saving}
                    className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                    Add
                  </button>
                </div>
              </Panel>

              {planned && (
                <Panel className="overflow-hidden">
                  <div className="px-5 py-3 border-b border-line">
                    <h3 className="text-sm font-medium">Plan for this week</h3>
                    <p className="text-xs text-muted mt-0.5">
                      About 2 hours per assignment, in 1-hour sessions, finished a day before it&apos;s due.
                    </p>
                  </div>
                  <div className="divide-y divide-line">
                    {plan.days.map((d, i) =>
                      d.sessions.length === 0 ? null : (
                        <div key={i} className="px-5 py-3 flex gap-4">
                          <div className="w-24 shrink-0 text-xs font-medium pt-0.5">{dayName(d.start, i)}</div>
                          <ul className="flex-1 min-w-0 space-y-1">
                            {d.sessions.map((s, j) => (
                              <li key={j} dir="auto" className={cn("text-sm truncate", s.overdue && "text-red-500")}>
                                1h · {s.title}
                                {s.overdue && <span className="text-xs"> (overdue)</span>}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )
                    )}
                  </div>
                  {plan.unplanned > 0 && (
                    <div className="px-5 py-2 border-t border-line text-xs text-muted">
                      {plan.unplanned} more hour{plan.unplanned === 1 ? "" : "s"} didn&apos;t fit (max 3 a day).
                    </div>
                  )}
                </Panel>
              )}

              {courses.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by course">
                  {chip("all", "All")}
                  {courses.map((c) => chip(c.id, c.code || c.name))}
                  {chip("none", "No course")}
                </div>
              )}

              {OPEN_GROUPS.map((g) =>
                groups[g].length === 0 ? null : (
                  <Panel key={g} className="overflow-hidden">
                    <div className="px-5 py-3 border-b border-line flex items-center justify-between">
                      <h3 className={cn("text-sm font-medium", g === "overdue" && "text-red-500")}>{DUE_GROUP_LABELS[g]}</h3>
                      <span className="text-xs text-muted">{groups[g].length}</span>
                    </div>
                    <div className="divide-y divide-line">{groups[g].map(row)}</div>
                  </Panel>
                )
              )}

              {assignments.length > 0 && OPEN_GROUPS.every((g) => groups[g].length === 0) && (
                <Panel className="p-8 text-center">
                  <div className="text-sm font-medium mb-1">Nothing due</div>
                  <div className="text-xs text-muted">
                    {filter === "all" ? "You're all caught up." : "No open assignments for this course."}
                  </div>
                </Panel>
              )}

              {groups.done.length > 0 && (
                <Panel className="overflow-hidden">
                  <button
                    onClick={() => setShowDone((s) => !s)}
                    aria-expanded={showDone}
                    className="w-full px-5 py-3 flex items-center gap-2 text-left"
                  >
                    {showDone ? (
                      <ChevronDown className="w-4 h-4 text-muted" strokeWidth={1.75} />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-muted" strokeWidth={1.75} />
                    )}
                    <h3 className="text-sm font-medium flex-1">{DUE_GROUP_LABELS.done}</h3>
                    <span className="text-xs text-muted">{groups.done.length}</span>
                  </button>
                  {showDone && <div className="divide-y divide-line border-t border-line">{groups.done.map(row)}</div>}
                </Panel>
              )}
            </div>
          </div>
        )}
      </main>
    </>
  );
}
