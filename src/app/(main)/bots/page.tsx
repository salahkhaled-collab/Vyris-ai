"use client";

// Vyris Bots: ready-made and custom assistants, each with its own job and tool areas.
import { useEffect, useState } from "react";
import { MessageSquare, Pencil, Plus, Trash2, Users } from "lucide-react";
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
}
type Draft = { id?: string; name: string; description: string; instructions: string; areas: string[]; shared: boolean };

const BTN = "px-3 py-1.5 rounded-lg text-xs font-medium";
const blank: Draft = { name: "", description: "", instructions: "", areas: ["tasks"], shared: false };
const areaLabel = (id: string) => BOT_AREAS.find((a) => a.id === id)?.label ?? id;

export default function BotsPage() {
  const [bots, setBots] = useState<BotRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const r = await fetch("/api/bots").catch(() => null);
    if (!r?.ok) return setError("Couldn't load your bots. Refresh to try again.");
    setBots((await r.json()).bots ?? []);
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
    const { id, ...body } = draft;
    const d = await send(id ? `/api/bots/${encodeURIComponent(id)}` : "/api/bots", id ? "PATCH" : "POST", body);
    if (d) setDraft(null);
  }

  const used = new Set((bots ?? []).filter((b) => b.mine).map((b) => b.template));

  return (
    <>
      <Topbar eyebrow="AI" title="Bots" />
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

        <section>
          <h2 className="font-display text-lg mb-3">Ready-made bots</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {BOT_TEMPLATES.map((t) => (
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

        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-lg">Your bots</h2>
            <button onClick={() => setDraft({ ...blank })} className={cn(BTN, "flex items-center gap-1.5 bg-panel-2")}>
              <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              New bot
            </button>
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

          {!bots && !error && <p className="text-sm text-muted">Loading...</p>}
          {bots && bots.length === 0 && !draft && <p className="text-sm text-muted">No bots yet. Add a ready-made one above or make your own.</p>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
                <div className="flex gap-2 mt-3">
                  <button onClick={() => openAskVyris({ botId: b.id })} className={cn(BTN, "flex items-center gap-1.5 bg-brass text-white")}>
                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.9} />
                    Chat
                  </button>
                  {b.mine && (
                    <>
                      <button
                        onClick={() => setDraft({ id: b.id, name: b.name, description: b.description, instructions: b.instructions, areas: b.areas, shared: b.shared })}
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
              </Panel>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}

function confirmDelete(b: BotRow): boolean {
  return window.confirm(`Delete "${b.name}"? This can't be undone.${b.shared ? " Your teammates will lose it too." : ""}`);
}
