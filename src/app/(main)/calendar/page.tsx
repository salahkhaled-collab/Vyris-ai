"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { connectGoogle } from "@/lib/google-connect";
import { connectOutlook } from "@/lib/outlook-connect";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Plus, X, Trash2, Bell, Users, CheckSquare } from "lucide-react";

interface CalEvent {
  id: string;
  date: string | null;
  time: string;
  title: string;
  kind?: "meeting" | "reminder";
}

interface DueTask {
  id: string;
  title: string;
  dueDate: string;
  status: string;
}

function KindDot({ kind }: { kind?: CalEvent["kind"] | "task" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block w-1.5 h-1.5 shrink-0",
        kind === "task" ? "rounded-sm bg-signal" : "rounded-full",
        kind === "reminder" ? "bg-[#c07a2c]" : kind !== "task" && "bg-brass"
      )}
    />
  );
}

function dueTime(t: DueTask): string {
  const d = new Date(t.dueDate);
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0) return "Due";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function dueDayKey(t: DueTask): string {
  const d = new Date(t.dueDate);
  if (dueTime(t) === "Due") return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).toDateString();
  return d.toDateString();
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function CalendarPage() {
  const { status } = useSession();
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outlookAvailable, setOutlookAvailable] = useState(false);
  const [cursor, setCursor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formStartTime, setFormStartTime] = useState("");
  const [formEndTime, setFormEndTime] = useState("");
  const [formAllDay, setFormAllDay] = useState(false);
  const [formKind, setFormKind] = useState<"reminder" | "meeting">("reminder");
  const [formError, setFormError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<DueTask[]>([]);
  const [taskSync, setTaskSync] = useState<{ enabled: boolean; syncError: string | null } | null>(null);
  const [taskSyncBusy, setTaskSyncBusy] = useState(false);

  const fetchEvents = useCallback(() => {
    setLoading(true);
    fetch(`/api/calendar?range=month&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          setError(data.message ?? "Could not load your calendar.");
          setOutlookAvailable(Boolean(data.outlookAvailable));
        } else {
          setEvents(data.events);
          setError(null);
        }
      })
      .catch(() => setError("Could not reach Google Calendar."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    fetchEvents();
  }, [status, fetchEvents]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const monthStart = new Date(year, month, 1);
  const gridStart = new Date(monthStart);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());

  const days: Date[] = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(d.getDate() + i);
    return d;
  });

  const gridEndMs = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + 42).getTime();
  const gridStartMs = gridStart.getTime();

  const fetchTasks = useCallback(() => {
    const from = new Date(gridStartMs - 86_400_000).toISOString();
    const to = new Date(gridEndMs + 86_400_000).toISOString();
    fetch(`/api/calendar/tasks?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { enabled: boolean; syncError: string | null; tasks: DueTask[] } | null) => {
        if (!data) return;
        setTasks(data.tasks);
        setTaskSync({ enabled: data.enabled, syncError: data.syncError });
      })
      .catch(() => {});
  }, [gridStartMs, gridEndMs]);

  useEffect(() => {
    if (status !== "authenticated") return;
    fetchTasks();
  }, [status, fetchTasks]);

  async function toggleTaskSync(enabled: boolean) {
    setTaskSyncBusy(true);
    await fetch("/api/calendar/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }).catch(() => null);
    setTaskSyncBusy(false);
    fetchTasks();
    fetchEvents();
  }

  const tasksByDay = tasks.reduce<Record<string, DueTask[]>>((acc, t) => {
    (acc[dueDayKey(t)] ??= []).push(t);
    return acc;
  }, {});

  const eventsByDay = events.reduce<Record<string, CalEvent[]>>((acc, e) => {
    if (!e.date) return acc;
    const key = new Date(e.date).toDateString();
    if ((tasksByDay[key] ?? []).some((t) => e.title === `Task due: ${t.title}`)) return acc;
    (acc[key] ??= []).push(e);
    return acc;
  }, {});

  const today = new Date().toDateString();
  const selectedEvents = selectedDay ? eventsByDay[selectedDay] ?? [] : [];
  const selectedTasks = selectedDay ? tasksByDay[selectedDay] ?? [] : [];

  function openAddModal(prefillDate?: string) {
    setFormTitle("");
    setFormAllDay(false);
    setFormKind("reminder");
    setFormStartTime("");
    setFormEndTime("");
    setFormDate(prefillDate ?? new Date().toISOString().slice(0, 10));
    setFormError(null);
    setShowAddModal(true);
  }

  async function handleCreateEvent() {
    if (!formTitle.trim() || !formDate) {
      setFormError("Title and date are required.");
      return;
    }

    const startTime = formAllDay
      ? formDate
      : `${formDate}T${formStartTime || "09:00"}:00`;
    if (!formAllDay && formKind === "reminder" && !formStartTime) {
      setFormError("Pick a time for the reminder, or make it all day.");
      return;
    }
    const endTime = formAllDay
      ? formDate
      : `${formDate}T${formEndTime || formStartTime || "10:00"}:00`;

    setSaving(true);
    setFormError(null);

    try {
      const res = await fetch("/api/calendar/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: formKind,
          title: formTitle.trim(),
          startTime,
          endTime,
          allDay: formAllDay,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setFormError(
          res.status === 403
            ? "Reconnect Google Calendar to add events."
            : data.message ?? "Could not create the event."
        );
        return;
      }

      setShowAddModal(false);
      fetchEvents();
    } catch {
      setFormError("Could not reach Google Calendar.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteEvent(eventId: string) {
    setDeletingId(eventId);
    try {
      const res = await fetch(`/api/calendar/events?eventId=${encodeURIComponent(eventId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.message ?? "Could not delete the event.");
        return;
      }
      setConfirmDeleteId(null);
      fetchEvents();
    } catch {
      setError("Could not reach Google Calendar.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      <Topbar eyebrow="Work" title="Calendar" />

      <main className="flex-1 overflow-y-auto scroll-thin px-6 lg:px-10 py-8 space-y-6">
        {status !== "authenticated" && (
          <Panel className="p-8 text-center">
            <CalendarIcon className="w-8 h-8 text-muted mx-auto mb-3" strokeWidth={1.5} />
            <div className="text-sm font-medium mb-1">Connect Google Calendar</div>
            <div className="text-xs text-muted mb-4">See your month at a glance.</div>
            <button
              onClick={() => connectGoogle("calendar")}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-brass text-white"
            >
              Connect
            </button>
          </Panel>
        )}

        {status === "authenticated" && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl">
                {cursor.toLocaleDateString([], { month: "long", year: "numeric" })}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setCursor(new Date(year, month - 1, 1))}
                  className="p-2 rounded-lg bg-panel-2 hover:bg-black/[0.06]"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  onClick={() => setCursor(new Date())}
                  className="px-3 py-2 rounded-lg text-xs bg-panel-2 hover:bg-black/[0.06]"
                >
                  Today
                </button>
                <button
                  onClick={() => setCursor(new Date(year, month + 1, 1))}
                  className="p-2 rounded-lg bg-panel-2 hover:bg-black/[0.06]"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  onClick={() => openAddModal()}
                  className="ml-2 flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-brass text-white hover:bg-brass/90"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                  Add
                </button>
              </div>
            </div>

            {loading && <div className="text-sm text-muted py-8 text-center">Loading…</div>}
            {error && (
              <Panel className="p-6 text-sm text-muted">
                {error}{" "}
                <button onClick={() => connectGoogle("calendar")} className="text-brass underline">
                  {outlookAvailable ? "Connect Google" : "Connect"}
                </button>
                {outlookAvailable && (
                  <>
                    {" or "}
                    <button onClick={() => connectOutlook()} className="text-brass underline">
                      Connect Outlook
                    </button>
                  </>
                )}
              </Panel>
            )}

            {taskSync && (
              <Panel className="p-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={taskSync.enabled}
                    disabled={taskSyncBusy}
                    onChange={(e) => void toggleTaskSync(e.target.checked)}
                  />
                  Add my task deadlines to my calendar
                </label>
                <p className="text-xs text-muted mt-1">
                  Tasks with a due date that are yours appear in your Google or Outlook calendar. Finished tasks are removed.
                </p>
                {taskSync.syncError && (
                  <p role="status" className="text-xs text-red-600 mt-1">
                    Last sync problem: {taskSync.syncError}. Vyris will try again.
                  </p>
                )}
              </Panel>
            )}

            {!loading && (
              <Panel className="overflow-hidden">
                <div className="grid grid-cols-7 border-b border-line">
                  {WEEKDAYS.map((d) => (
                    <div key={d} className="px-3 py-2 text-center text-[11px] uppercase tracking-[0.1em] text-muted">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {days.map((day) => {
                    const key = day.toDateString();
                    const inMonth = day.getMonth() === month;
                    const dayEvents = eventsByDay[key] ?? [];
                    const dayTasks = tasksByDay[key] ?? [];
                    const dayItems = [
                      ...dayTasks.map((t) => ({ id: `task-${t.id}`, title: t.title, kind: "task" as const })),
                      ...dayEvents,
                    ];
                    const isToday = key === today;
                    return (
                      <button
                        key={key}
                        onClick={() => setSelectedDay(key)}
                        className={cn(
                          "min-h-[88px] border-b border-r border-line p-2 text-left transition-colors hover:bg-black/[0.03]",
                          !inMonth && "opacity-40",
                          selectedDay === key && "bg-brass-soft"
                        )}
                      >
                        <div
                          className={cn(
                            "text-xs font-mono w-5 h-5 flex items-center justify-center rounded-full",
                            isToday && "bg-brass text-white"
                          )}
                        >
                          {day.getDate()}
                        </div>
                        <div className="mt-1 space-y-0.5">
                          {dayItems.slice(0, 2).map((e) => (
                            <div key={e.id} className="flex items-center gap-1 text-[10px] text-muted min-w-0">
                              <KindDot kind={e.kind} />
                              <span className="truncate">{e.title}</span>
                            </div>
                          ))}
                          {dayItems.length > 2 && (
                            <div className="text-[10px] text-brass">+{dayItems.length - 2} more</div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Panel>
            )}

            {selectedDay && (
              <Panel className="p-6">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-lg">
                    {new Date(selectedDay).toLocaleDateString([], {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                    })}
                  </h3>
                  <button
                    onClick={() => openAddModal(new Date(selectedDay).toISOString().slice(0, 10))}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-panel-2 hover:bg-black/[0.06]"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                    Add
                  </button>
                </div>
                {selectedTasks.length > 0 && (
                  <div className="space-y-2 mb-2">
                    {selectedTasks.map((t) => (
                      <Link
                        key={t.id}
                        href={`/tasks?task=${encodeURIComponent(t.id)}`}
                        className="flex items-center gap-3 text-sm min-w-0 hover:text-brass"
                      >
                        <span className="font-mono text-xs text-muted w-16 shrink-0">{dueTime(t)}</span>
                        <CheckSquare className="w-3.5 h-3.5 text-signal shrink-0" strokeWidth={1.75} aria-label="Task" />
                        <span dir="auto" className={cn("truncate", t.status === "DONE" && "line-through text-muted")}>
                          {t.title}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
                {selectedEvents.length === 0 ? (
                  selectedTasks.length === 0 && <div className="text-sm text-muted">Nothing scheduled.</div>
                ) : (
                  <div className="space-y-2">
                    {selectedEvents.map((e) => (
                      <div
                        key={e.id}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs text-muted w-16 shrink-0">{e.time}</span>
                          {e.kind === "reminder" ? (
                            <Bell className="w-3.5 h-3.5 text-[#a4561b] shrink-0" strokeWidth={1.75} aria-label="Reminder" />
                          ) : (
                            <Users className="w-3.5 h-3.5 text-brass shrink-0" strokeWidth={1.75} aria-label="Meeting" />
                          )}
                          <span dir="auto" className="truncate">{e.title}</span>
                        </div>

                        {confirmDeleteId === e.id ? (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleDeleteEvent(e.id)}
                              disabled={deletingId === e.id}
                              className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50"
                            >
                              {deletingId === e.id ? "Deleting…" : "Confirm"}
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-xs text-muted hover:underline"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(e.id)}
                            className="p-1.5 rounded hover:bg-black/[0.06] border border-line"
                            aria-label="Delete event"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-muted" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            )}
          </>
        )}

        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
            <Panel className="w-full max-w-md p-6 relative">
              <button
                onClick={() => setShowAddModal(false)}
                className="absolute top-4 right-4 p-1 rounded-lg hover:bg-black/[0.06]"
                aria-label="Close"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>

              <h3 className="font-display text-lg mb-4">Add to calendar</h3>

              <div className="space-y-3">
                <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-panel-2">
                  {(
                    [
                      ["reminder", "Reminder", Bell],
                      ["meeting", "Meeting", Users],
                    ] as const
                  ).map(([k, label, Icon]) => (
                    <button
                      key={k}
                      role="radio"
                      aria-checked={formKind === k}
                      onClick={() => setFormKind(k)}
                      className={cn(
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-md text-sm",
                        formKind === k ? "bg-panel shadow-sm font-medium" : "text-muted"
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted -mt-1">
                  {formKind === "reminder"
                    ? "A nudge at a time, like \u201cPay rent\u201d. Google shows a pop-up then, and it doesn\u2019t block your calendar."
                    : "Time blocked on your calendar, from start to end."}
                </p>
                <div>
                  <label className="text-xs text-muted block mb-1">Title</label>
                  <input dir="auto"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-line text-sm"
                    placeholder={formKind === "reminder" ? "e.g. Pay rent" : "e.g. Call with Atlas"}
                  />
                </div>

                <div>
                  <label className="text-xs text-muted block mb-1">Date</label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-line text-sm"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={formAllDay}
                    onChange={(e) => setFormAllDay(e.target.checked)}
                  />
                  All day
                </label>

                {!formAllDay && formKind === "reminder" && (
                  <div>
                    <label className="text-xs text-muted block mb-1">Time</label>
                    <input
                      type="time"
                      value={formStartTime}
                      onChange={(e) => setFormStartTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-line text-sm"
                    />
                  </div>
                )}

                {!formAllDay && formKind === "meeting" && (
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <label className="text-xs text-muted block mb-1">Start</label>
                      <input
                        type="time"
                        value={formStartTime}
                        onChange={(e) => setFormStartTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-line text-sm"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-xs text-muted block mb-1">End</label>
                      <input
                        type="time"
                        value={formEndTime}
                        onChange={(e) => setFormEndTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-line text-sm"
                      />
                    </div>
                  </div>
                )}

                {formError && <div className="text-xs text-red-600">{formError}</div>}

                <button
                  onClick={handleCreateEvent}
                  disabled={saving}
                  className="w-full mt-2 px-4 py-2 rounded-lg text-sm font-medium bg-brass text-white disabled:opacity-50"
                >
                  {saving ? "Adding…" : formKind === "reminder" ? "Add reminder" : "Add meeting"}
                </button>
              </div>
            </Panel>
          </div>
        )}
      </main>
    </>
  );
}