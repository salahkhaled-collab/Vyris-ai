"use client";

import { useEffect, useState } from "react";
import { Clock, MessageSquare, Pause, Pencil, Play, Plus, Trash2, Users } from "lucide-react";
import { PendingActions, type PendingActionView } from "@/components/ai/PendingActions";
import { ChatText } from "@/components/ai/ChatText";
import { DAY_NAMES, SCHEDULE_TASK_MAX, describeSchedule, scheduleOf } from "@/lib/bot-schedule";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { openAskVyris } from "@/lib/ask-vyris";
import { BOT_AREAS, BOT_DESCRIPTION_MAX, BOT_INSTRUCTIONS_MAX, BOT_NAME_MAX, BOT_TEMPLATES } from "@/lib/bots";

interface BotRow {
  id: string;
  name: string;
  description: string;
  instructions: string;
  areas: string[];
  shared: boolean;
  template: string | null;
  mine: boolean;
  owner: { name: string | null };
  scheduleKind: string | null;
  scheduleHour: number | null;
  scheduleDay: number | null;
  scheduleTask: string | null;
  lastRunAt: string | null;
  paused: boolean;
}
type Sched = { kind: "" | "DAILY" | "WEEKLY"; hour: number; day: number; task: string };
type Draft = { id?: string; name: string; description: string; instructions: string; areas: string[]; shared: boolean; sched: Sched };
interface RunRow {
  id: string;
  status: string;
  reply: string;
  actions: PendingActionView[];
  handled: Record<string, "done" | "dismissed">;
  createdAt: string;
  bot: { id: string; name: string };
}
const noSched: Sched = { kind: "", hour: 9, day: 5, task: "" };

const BTN = "px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap";
const blank: Draft = { name: "", description: "", instructions: "", areas: ["tasks"], shared: false, sched: noSched };
const areaLabel = (id: string) => BOT_AREAS.find((a) => a.id === id)?.label ?? id;

export default function BotsPage() {
  const [bots, setBots] = useState<BotRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<{ botId: string; runId: string } | null>(null);
  const lastRunRow = lastRun ? runs.find((r) => r.id === lastRun.runId) ?? null : null;
  const mineBots = (bots ?? []).filter((b) => b.mine && scheduleOf(b));
  const allPaused = mineBots.length > 0 && mineBots.every((b) => b.paused);
  const availableTemplates = BOT_TEMPLATES.filter((t) => !(bots ?? []).some((b) => b.mine && b.template === t.id));

  async function load() {
    const r = await fetch("/api/bots").catch(() => null);
    if (!r?.ok) return setError("Couldn't load your bots. Refresh to try again.");
    setBots((await r.json()).bots ?? []);
    const rr = await fetch("/api/bots/runs").catch(() => null);
    if (rr?.ok) setRuns((await rr.json()).runs ?? []);
  }

  async function runNow(b: BotRow) {
    setRunning(b.id);
    setLastRun(null);
    const d = await send(`/api/bots/${encodeURIComponent(b.id)}/run`, "POST");
    setRunning(null);
    if (d?.run?.id) setLastRun({ botId: b.id, runId: d.run.id });
  }

  function remember(runId: string, actionId: string, state: "done" | "dismissed") {
    void fetch(`/api/bots/runs/${encodeURIComponent(runId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionId, state }),
    }).catch(() => null);
  }
  useEffect(() => {
    void load();
  }, []);

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message ?? "That didn't work. Try again.");
      await load();
      return d;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!draft) return;
    const { id, sched, ...rest } = draft;
    const schedule = sched.kind ? { kind: sched.kind, hour: sched.hour, day: sched.kind === "WEEKLY" ? sched.day : null, task: sched.task } : null;
    const d = await send(id ? `/api/bots/${encodeURIComponent(id)}` : "/api/bots", id ? "PATCH" : "POST", { ...rest, schedule });
    if (d) setDraft(null);
  }

  const used = new Set((bots ?? []).filter((b) => b.mine).map((b) => b.template));

  return (
    <>
      <Topbar eyebrow="Operations" title="Bots" />
      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 py-6 space-y-6">
        <p className="text-sm text-muted max-w-2xl">
          A bot is an assistant with one job. It uses only the areas you choose, works with your own access, and every change it proposes
          still waits for your Approve. Pick one in the chat panel, or press Chat below.
        </p>

        {error && (
          <div className="text-xs text-red-500" role="alert">
            {error}
          </div>
        )}

        {availableTemplates.length > 0 && (
        <section>
          <h2 className="font-display text-lg mb-3">Ready-made bots</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {availableTemplates.map((t) => (
              <Panel key={t.id} className="p-4 flex flex-col">
                <div className="font-medium text-sm">{t.name}</div>
                <p className="text-xs text-muted mt-1 flex-1">{t.description}</p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {t.areas.map((a) => (
                    <span key={a} className="text-[10px] px-2 py-0.5 rounded-full bg-panel-2 text-muted">
                      {areaLabel(a)}
                    </span>
                  ))}
                </div>
                <button
                  onClick={() => void send("/api/bots", "POST", { template: t.id })}
                  disabled={busy || used.has(t.id)}
                  className={cn(BTN, "mt-3 self-start bg-brass text-white disabled:opacity-50")}
                >
                  {used.has(t.id) ? "Added" : "Add"}
                </button>
              </Panel>
            ))}
          </div>
        </section>
        )}

        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-lg">Your bots</h2>
            <div className="flex gap-2">
              {mineBots.length > 0 && (
                <button
                  onClick={() => void send("/api/bots", "PATCH", { paused: !allPaused })}
                  disabled={busy}
                  className={cn(BTN, "flex items-center gap-1.5 bg-panel-2 disabled:opacity-50")}
                >
                  {allPaused ? <Play className="w-3.5 h-3.5" strokeWidth={1.9} /> : <Pause className="w-3.5 h-3.5" strokeWidth={1.9} />}
                  {allPaused ? "Resume all" : "Pause all"}
                </button>
              )}
              <button onClick={() => setDraft({ ...blank })} className={cn(BTN, "flex items-center gap-1.5 bg-panel-2")}>
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                New bot
              </button>
            </div>
          </div>

          {draft && (
            <Panel className="p-4 mb-4 space-y-3" role="form" aria-label={draft.id ? "Edit bot" : "New bot"}>
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                maxLength={BOT_NAME_MAX}
                placeholder="Name, e.g. Client Update Bot"
                aria-label="Name"
                dir="auto"
                className="w-full bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm"
              />
              <input
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                maxLength={BOT_DESCRIPTION_MAX}
                placeholder="One line: what it's for (optional)"
                aria-label="Description"
                dir="auto"
                className="w-full bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm"
              />
              <textarea
                value={draft.instructions}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
                maxLength={BOT_INSTRUCTIONS_MAX}
                rows={5}
                placeholder="Its job, in plain words: what to focus on, what to produce, tone and format."
                aria-label="Instructions"
                dir="auto"
                className="w-full bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm"
              />
              <fieldset>
                <legend className="text-xs font-medium mb-1.5">It can use</legend>
                <div className="flex flex-wrap gap-2">
                  {BOT_AREAS.map((a) => {
                    const on = draft.areas.includes(a.id);
                    return (
                      <label key={a.id} className={cn("text-xs px-2.5 py-1 rounded-full border cursor-pointer", on ? "bg-brass-soft text-brass border-brass" : "border-line text-muted")}>
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={on}
                          onChange={() => setDraft({ ...draft, areas: on ? draft.areas.filter((x) => x !== a.id) : [...draft.areas, a.id] })}
                        />
                        {a.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-xs font-medium mb-1.5">Run on a schedule</legend>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={draft.sched.kind}
                    onChange={(e) => setDraft({ ...draft, sched: { ...draft.sched, kind: e.target.value as Sched["kind"] } })}
                    aria-label="Schedule"
                    className="bg-panel-2 border border-line rounded-lg px-2 py-1.5"
                  >
                    <option value="">No, chat only</option>
                    <option value="DAILY">Every day</option>
                    <option value="WEEKLY">Every week</option>
                  </select>
                  {draft.sched.kind === "WEEKLY" && (
                    <select
                      value={draft.sched.day}
                      onChange={(e) => setDraft({ ...draft, sched: { ...draft.sched, day: Number(e.target.value) } })}
                      aria-label="Day"
                      className="bg-panel-2 border border-line rounded-lg px-2 py-1.5"
                    >
                      {DAY_NAMES.map((d, i) => (
                        <option key={d} value={i}>
                          on {d}
                        </option>
                      ))}
                    </select>
                  )}
                  {draft.sched.kind && (
                    <select
                      value={draft.sched.hour}
                      onChange={(e) => setDraft({ ...draft, sched: { ...draft.sched, hour: Number(e.target.value) } })}
                      aria-label="Hour"
                      className="bg-panel-2 border border-line rounded-lg px-2 py-1.5"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          at {String(h).padStart(2, "0")}:00
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {draft.sched.kind && (
                  <textarea
                    value={draft.sched.task}
                    onChange={(e) => setDraft({ ...draft, sched: { ...draft.sched, task: e.target.value } })}
                    maxLength={SCHEDULE_TASK_MAX}
                    rows={2}
                    placeholder="What it does on each run, e.g. Write this week's update for each active client project."
                    aria-label="Scheduled task"
                    dir="auto"
                    className="w-full bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm"
                  />
                )}
                {draft.sched.kind && (
                  <p className="text-[11px] text-muted">
                    Runs in your time zone. Changes it proposes are saved under Recent runs and wait for your approval.
                  </p>
                )}
              </fieldset>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={draft.shared} onChange={(e) => setDraft({ ...draft, shared: e.target.checked })} />
                Share with everyone in this workspace (they use it with their own access)
              </label>
              <div className="flex gap-2">
                <button onClick={() => void save()} disabled={busy} className={cn(BTN, "bg-brass text-white disabled:opacity-60")}>
                  {draft.id ? "Save" : "Create bot"}
                </button>
                <button onClick={() => setDraft(null)} className={cn(BTN, "bg-panel-2")}>
                  Cancel
                </button>
              </div>
            </Panel>
          )}

          {!bots && !error && <p className="text-sm text-muted">Loading…</p>}
          {bots && bots.length === 0 && !draft && <p className="text-sm text-muted">No bots yet. Add a ready-made one above or make your own.</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(bots ?? []).map((b) => (
              <Panel key={b.id} className="p-4 flex flex-col">
                <div className="flex items-center gap-2">
                  <span dir="auto" className="font-medium text-sm truncate">{b.name}</span>
                  {b.shared && (
                    <span className="flex items-center gap-1 text-[10px] text-muted">
                      <Users className="w-3 h-3" strokeWidth={1.75} />
                      {b.mine ? "Shared" : `by ${b.owner.name ?? "a teammate"}`}
                    </span>
                  )}
                </div>
                <p dir="auto" className="text-xs text-muted mt-1 flex-1">{b.description || b.instructions.slice(0, 140)}</p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {b.areas.map((a) => (
                    <span key={a} className="text-[10px] px-2 py-0.5 rounded-full bg-panel-2 text-muted">
                      {areaLabel(a)}
                    </span>
                  ))}
                </div>
                {b.mine && scheduleOf(b) && (
                  <div className="flex items-center gap-1 text-[11px] text-muted mt-2">
                    <Clock className="w-3 h-3" strokeWidth={1.75} />
                    {b.paused ? `Paused (${describeSchedule(scheduleOf(b))})` : `On: ${describeSchedule(scheduleOf(b))}`}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-3">
                  <button onClick={() => openAskVyris({ botId: b.id })} className={cn(BTN, "flex items-center gap-1.5 bg-brass text-white")}>
                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.9} />
                    Chat
                  </button>
                  {b.mine && (
                    <>
                      <button
                        onClick={() => void runNow(b)}
                        disabled={running !== null}
                        title="Run its scheduled task now (or its job for today)"
                        className={cn(BTN, "flex items-center gap-1.5 bg-panel-2 disabled:opacity-50")}
                      >
                        <Play className="w-3.5 h-3.5" strokeWidth={1.9} />
                        {running === b.id ? "Running…" : <>Run<span className="hidden sm:inline"> now</span></>}
                      </button>
                      {scheduleOf(b) && (
                        <button
                          onClick={() => void send(`/api/bots/${encodeURIComponent(b.id)}`, "PATCH", { paused: !b.paused })}
                          disabled={busy}
                          aria-pressed={b.paused}
                          aria-label={`${b.paused ? "Resume" : "Pause"} ${b.name}`}
                          className={cn(BTN, "flex items-center gap-1.5 bg-panel-2 disabled:opacity-50")}
                        >
                          {b.paused ? <Play className="w-3.5 h-3.5" strokeWidth={1.9} /> : <Pause className="w-3.5 h-3.5" strokeWidth={1.9} />}
                          <span className="hidden sm:inline">{b.paused ? "Resume" : "Pause"}</span>
                        </button>
                      )}
                      <button
                        onClick={() =>
                          setDraft({
                            id: b.id,
                            name: b.name,
                            description: b.description,
                            instructions: b.instructions,
                            areas: b.areas,
                            shared: b.shared,
                            sched: b.scheduleKind
                              ? { kind: b.scheduleKind as Sched["kind"], hour: b.scheduleHour ?? 9, day: b.scheduleDay ?? 5, task: b.scheduleTask ?? "" }
                              : noSched,
                          })
                        }
                        aria-label={`Edit ${b.name}`}
                        className={cn(BTN, "bg-panel-2")}
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.9} />
                      </button>
                      <button
                        onClick={() => confirmDelete(b) && void send(`/api/bots/${encodeURIComponent(b.id)}`, "DELETE")}
                        aria-label={`Delete ${b.name}`}
                        className={cn(BTN, "text-muted hover:text-red-500")}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} />
                      </button>
                    </>
                  )}
                </div>
                {lastRun?.botId === b.id && lastRunRow && (
                  <div role="status" className="mt-3 pt-3 border-t border-line text-xs">
                    <div className={cn("font-medium", lastRunRow.status === "SUCCESS" ? "text-ink-text" : "text-red-500")}>
                      {lastRunRow.status === "SUCCESS" ? "Ran just now" : runLabel(lastRunRow)}
                    </div>
                    <ChatText text={lastRunRow.reply} className="text-xs text-muted mt-1" />
                    {lastRunRow.actions.length > 0 && (
                      <a href="#recent-runs" className="inline-block mt-1 text-brass hover:underline">
                        Review {lastRunRow.actions.length} proposed change{lastRunRow.actions.length === 1 ? "" : "s"} in Recent runs
                      </a>
                    )}
                  </div>
                )}
              </Panel>
            ))}
          </div>
        </section>

        {runs.length > 0 && (
          <section id="recent-runs">
            <h2 className="font-display text-lg mb-3">Recent runs</h2>
            <div className="space-y-3">
              {runs.map((run) => (
                <Panel key={run.id} className="p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-sm">{run.bot.name}</span>
                    <span className={cn(run.status === "SUCCESS" ? "text-muted" : "text-red-500")}>
                      {new Date(run.createdAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                      {run.status !== "SUCCESS" && ` · ${runLabel(run)}`}
                    </span>
                  </div>
                  <ChatText text={run.reply} className="text-sm mt-2" />
                  {run.actions.length > 0 && (
                    <div className="mt-3">
                      <PendingActions actions={run.actions} handled={run.handled} runId={run.id} onSettled={(id, st) => remember(run.id, id, st)} />
                    </div>
                  )}
                </Panel>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}

function runLabel(run: { status: string; createdAt: string }): string {
  if (run.status === "RUNNING") return Date.now() - new Date(run.createdAt).getTime() > 10 * 60_000 ? "Didn't finish" : "Running…";
  return run.status === "FAILED" ? "Failed" : "Skipped";
}

function confirmDelete(b: BotRow): boolean {
  return window.confirm(`Delete "${b.name}"? This can't be undone.${b.shared ? " Your teammates will lose it too." : ""}`);
}
