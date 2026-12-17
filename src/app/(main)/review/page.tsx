"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Loader2, Mail } from "lucide-react";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { ErrorState } from "@/components/ui/ErrorState";
import { cn } from "@/lib/utils";
import { reviewLink } from "@/lib/email-tasks";
import { SampleDataButton } from "@/components/demo/SampleDataButton";

type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
interface Proposal {
  id: string;
  kind: "task" | "reply";
  title: string;
  detail: string;
  dueDate: string | null;
  priority: Priority | null;
  projectId: string | null;
}
interface Item {
  id: string;
  messageId: string;
  subject: string;
  fromName: string;
  snippet: string;
  receivedAt: string;
  proposals: Proposal[];
}

const PRIORITIES: Priority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];
const PRIORITY_LABEL: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };
const input =
  "bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass";
const primary = "px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50";
const secondary = "px-3 py-1.5 rounded-lg text-xs font-medium bg-panel-2 border border-line disabled:opacity-50";

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default function ReviewPage() {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ taskId: string; title: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [welcome, setWelcome] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/email-review").catch(() => null);
    if (!res?.ok) return setLoadFailed(true);
    const data = await res.json();
    setItems(data.items);
    setProjects(data.projects);
    setDemo(Boolean(data.demo));
    setLoadFailed(false);
  }, []);

  const scan = useCallback(async () => {
    setScanning(true);
    setNotice(null);
    const res = await fetch("/api/email-review", { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setNotice(data?.message ?? (res?.ok ? null : "Couldn't check your email right now."));
    if (data?.proposed > 0) await load();
    setScanning(false);
  }, [load]);

  useEffect(() => {
    setWelcome(new URLSearchParams(window.location.search).get("welcome") === "1");
    void load().then(scan);
  }, [load, scan]);

  function patch(id: string, change: Partial<Proposal>) {
    setItems((prev) => prev?.map((i) => ({ ...i, proposals: i.proposals.map((p) => (p.id === id ? { ...p, ...change } : p)) })) ?? null);
  }

  function drop(id: string) {
    setItems((prev) => prev?.map((i) => ({ ...i, proposals: i.proposals.filter((p) => p.id !== id) })).filter((i) => i.proposals.length > 0) ?? null);
  }

  async function decide(p: Proposal, action: "approve" | "dismiss"): Promise<boolean> {
    setBusy(p.id);
    setError(null);
    const body =
      action === "approve" && p.kind === "task"
        ? { action, title: p.title, dueDate: day(p.dueDate) || null, priority: p.priority ?? "MEDIUM", projectId: p.projectId }
        : { action };
    const res = await fetch(`/api/email-review/${p.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      setError(data?.message ?? "Couldn't save that. Try again.");
      return false;
    }
    drop(p.id);
    if (editing === p.id) setEditing(null);
    if (data.taskId && !data.already) setDone((d) => [...d, { taskId: data.taskId, title: p.title }]);
    if (action === "approve" && data.url) {
      if (demo) setNotice("In your real workspace this opens the reply in your inbox, where you edit it and click Send. The demo sends nothing.");
      else router.push(data.url);
    }
    return true;
  }

  async function approveAll() {
    const tasks = (items ?? []).flatMap((i) => i.proposals.filter((p) => p.kind === "task"));
    for (const p of tasks) if (!(await decide(p, "approve"))) break;
  }

  const taskCount = (items ?? []).reduce((n, i) => n + i.proposals.filter((p) => p.kind === "task").length, 0);
  const projectName = (id: string | null) => projects.find((p) => p.id === id)?.title ?? "Inbox";

  return (
    <>
      <Topbar eyebrow="Work" title="Review" titleIcon={ClipboardCheck} statusText={scanning ? "Checking new email…" : undefined} />
      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 pt-3 pb-8 lg:py-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">Vyris reads new email and suggests tasks and replies. Nothing happens until you approve it.</p>
          <div className="flex gap-2 [&>button]:whitespace-nowrap">
            <button onClick={() => void scan()} disabled={scanning} className={cn(secondary, "flex items-center gap-1.5")}>
              {scanning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {scanning ? "Checking…" : "Check email now"}
            </button>
            {taskCount > 1 && (
              <button onClick={() => void approveAll()} disabled={busy !== null} className={primary}>
                Approve all {taskCount} tasks
              </button>
            )}
          </div>
        </div>

        {welcome && (
          <Panel className="p-5 space-y-3" aria-label="What happens next">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl">Here&apos;s what happens next</h2>
              <button onClick={() => setWelcome(false)} className="text-xs text-muted hover:text-ink-text">
                Got it
              </button>
            </div>
            <ol className="space-y-2 text-sm list-decimal pl-5">
              <li>Vyris checks your inbox for new email about once an hour.</li>
              <li>When an email asks for something, a suggested task or reply draft shows up here.</li>
              <li>You approve, edit or dismiss it. Approved tasks stay linked to the email and can go on your calendar.</li>
            </ol>
            <p className="text-xs text-muted">
              No inbox yet?{" "}
              <Link href="/settings/integrations" className="text-brass underline">
                Connect Gmail or Outlook
              </Link>{" "}
              or try the sample data below.
            </p>
          </Panel>
        )}
        {notice && <div className="text-xs text-muted">{notice}</div>}
        {error && (
          <div className="text-sm text-red-500" role="alert">
            {error}
          </div>
        )}
        {done.length > 0 && (
          <div className="text-sm">
            Created {done.length} task{done.length === 1 ? "" : "s"}.{" "}
            <Link href={`/tasks?task=${done[done.length - 1].taskId}`} className="text-brass underline">
              Open the latest
            </Link>
          </div>
        )}
        {loadFailed && <ErrorState message="Couldn't load your review queue." onRetry={() => void load()} />}
        {items === null && !loadFailed && <Panel className="p-6 text-sm text-muted">Loading…</Panel>}
        {items?.length === 0 && (
          <Panel className="p-6 text-sm text-muted text-center space-y-4">
            <p>Nothing to review. New requests from your email will show up here.</p>
            {!demo && <SampleDataButton />}
          </Panel>
        )}

        {items?.map((item) => (
          <Panel key={item.id} className="p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate" dir="auto">
                  {item.subject}
                </div>
                <div className="text-xs text-muted truncate" dir="auto">
                  {item.fromName} · {when(item.receivedAt)}
                </div>
              </div>
              {demo ? (
                <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full bg-panel-2 text-muted">Sample email</span>
              ) : (
                <Link href={reviewLink(item.messageId)} className="shrink-0 flex items-center gap-1 text-xs text-brass hover:underline">
                  <Mail className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Open email
                </Link>
              )}
            </div>
            {item.snippet && (
              <p className="text-xs text-muted" dir="auto">
                {item.snippet}
              </p>
            )}

            <ul className="space-y-2">
              {item.proposals.map((p) => (
                <li key={p.id} className="rounded-lg border border-line bg-panel-2 p-3 space-y-2">
                  {p.kind === "reply" ? (
                    <>
                      <div className="text-[11px] uppercase tracking-[0.14em] text-muted">Reply draft</div>
                      <p className="text-sm whitespace-pre-wrap line-clamp-4" dir="auto">
                        {p.detail}
                      </p>
                    </>
                  ) : editing === p.id ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        dir="auto"
                        value={p.title}
                        onChange={(e) => patch(p.id, { title: e.target.value })}
                        maxLength={300}
                        aria-label="Task title"
                        className={cn(input, "sm:col-span-2")}
                      />
                      <input
                        type="date"
                        value={day(p.dueDate)}
                        onChange={(e) => patch(p.id, { dueDate: e.target.value || null })}
                        aria-label="Due date"
                        className={cn(input, "py-1.5")}
                      />
                      <select
                        value={p.priority ?? "MEDIUM"}
                        onChange={(e) => patch(p.id, { priority: e.target.value as Priority })}
                        aria-label="Priority"
                        className={cn(input, "py-1.5")}
                      >
                        {PRIORITIES.map((x) => (
                          <option key={x} value={x}>
                            {PRIORITY_LABEL[x]}
                          </option>
                        ))}
                      </select>
                      <select
                        value={p.projectId ?? ""}
                        onChange={(e) => patch(p.id, { projectId: e.target.value || null })}
                        aria-label="Project"
                        className={cn(input, "py-1.5 sm:col-span-2")}
                      >
                        <option value="">Inbox (default)</option>
                        {projects.filter((x) => x.title !== "Inbox").map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <>
                      <div className="text-sm" dir="auto">
                        {p.title}
                      </div>
                      <div className="text-[11px] text-muted" dir="auto">
                        {p.dueDate ? `Due ${when(p.dueDate)}` : "No date"} · {PRIORITY_LABEL[p.priority ?? "MEDIUM"]} · {projectName(p.projectId)}
                      </div>
                    </>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => void decide(p, "approve")}
                      disabled={busy !== null || (p.kind === "task" && !p.title.trim())}
                      className={primary}
                    >
                      {busy === p.id ? "Saving…" : p.kind === "reply" ? "Edit & send" : "Approve"}
                    </button>
                    {p.kind === "task" && (
                      <button onClick={() => setEditing(editing === p.id ? null : p.id)} disabled={busy !== null} className={secondary}>
                        {editing === p.id ? "Done" : "Edit"}
                      </button>
                    )}
                    <button onClick={() => void decide(p, "dismiss")} disabled={busy !== null} className="text-xs text-muted hover:text-ink-text">
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </main>
    </>
  );
}
