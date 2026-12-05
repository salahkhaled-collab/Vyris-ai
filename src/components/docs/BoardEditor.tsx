"use client";

// Whiteboard (ADR 0003 increment 4): an Excalidraw canvas stored as a Doc of
// kind BOARD with content { type: "board", elements }, with Miro-style
// additions: sticky notes, starter templates, and stickies -> Vyris tasks.
// Loaded only on demand (next/dynamic, no SSR). Single editor for now; saves
// go through the same autosave as documents.
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { StickyNote, ListPlus, ThumbsUp, Timer, LayoutTemplate, Maximize2, Minimize2 } from "lucide-react";
import { addVotes, clearVotes, votable, voteCounts, type VEl } from "@/lib/board-votes";
import { cn } from "@/lib/utils";
import { boardSignature, liveElements, type BoardContent } from "@/lib/board";
import { STICKY_COLORS, STICKY_SIZE, TEMPLATES, rightOfContent, sticky, taskTitleFromText, template, type Skeleton, type StickyColor, type TemplateId } from "@/lib/board-templates";

const Excalidraw = dynamic(async () => (await import("@excalidraw/excalidraw")).Excalidraw, {
  ssr: false,
  loading: () => <div className="h-full grid place-items-center text-sm text-muted">Loading board...</div>,
});

// Minimal shapes of the Excalidraw API and elements this component uses.
type El = { id: string; type: string; text?: string; isDeleted?: boolean; boundElements?: { id: string; type: string }[] | null };
type AppState = { scrollX: number; scrollY: number; width: number; height: number; zoom: { value: number }; selectedElementIds: Record<string, boolean> };
type Api = {
  getSceneElements: () => readonly El[];
  getSceneElementsIncludingDeleted: () => readonly unknown[];
  getAppState: () => AppState;
  updateScene: (s: { elements: readonly unknown[] }) => void;
  scrollToContent: (target?: readonly unknown[], opts?: { fitToContent?: boolean; animate?: boolean }) => void;
};

/** Text of each selected sticky/shape (its bound label) or text element; empty ones are skipped. */
function selectedTexts(api: Api): string[] {
  const s = api.getAppState();
  const els = api.getSceneElements();
  const byId = new Map(els.map((e) => [e.id, e]));
  const out: string[] = [];
  for (const id of Object.keys(s.selectedElementIds).filter((k) => s.selectedElementIds[k])) {
    const e = byId.get(id);
    if (!e || e.isDeleted) continue;
    if (e.type === "text") {
      // A label inside a selected container is counted with its container.
      const inSelectedBox = els.some((c) => s.selectedElementIds[c.id] && c.boundElements?.some((b) => b.id === e.id));
      if (!inSelectedBox && e.text) out.push(e.text);
      continue;
    }
    const label = e.boundElements?.find((b) => b.type === "text");
    const t = label ? byId.get(label.id)?.text : undefined;
    if (t) out.push(t);
  }
  return out.map(taskTitleFromText).filter((t): t is string => !!t).slice(0, 20);
}

export default function BoardEditor({
  content,
  editable = true,
  onChange,
  height = "70vh",
}: {
  content: BoardContent | null;
  editable?: boolean;
  onChange?: (content: BoardContent) => void;
  height?: string;
}) {
  const api = useRef<Api | null>(null);
  // Excalidraw calls onChange on every pointer move; only real drawing changes are saved.
  const last = useRef(boardSignature(content?.elements ?? []));
  // Excalidraw normalizes loaded elements (bumps versions) and reports that as a change;
  // its first report is the baseline, not an edit (saving it caused a false "someone else changed this").
  const seen = useRef(false);
  const [empty, setEmpty] = useState((content?.elements ?? []).length === 0);
  const [taskable, setTaskable] = useState(0);
  const [votableSel, setVotableSel] = useState(0);
  const [hasVotes, setHasVotes] = useState(false);
  const placed = useRef(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const on = () => setFullscreen(document.fullscreenElement === wrap.current && !!wrap.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await wrap.current?.requestFullscreen();
    } catch {
      // Browser refused (e.g. inside an iframe): the page layout already gives the board most of the screen.
    }
  }
  const [projects, setProjects] = useState<{ id: string; title: string }[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState<{ text: string; href?: string } | null>(null);

  // Stickies the assistant added (approved in the chat) wait in content.pending.
  // They're placed only once the canvas holds every stored element (placing them
  // earlier saved a board with only the new stickies), then saved as real elements.
  const storedCount = liveElements(content?.elements ?? []).length;
  const placePending = useCallback(
    async (a: Api) => {
      const pending = content?.pending;
      if (placed.current || !pending?.length) return;
      placed.current = true;
      const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
      const els = convertToExcalidrawElements(pending as never);
      const current = a.getSceneElementsIncludingDeleted();
      if (liveElements(current).length < storedCount) {
        placed.current = false; // canvas not fully loaded: try again on the next change report
        return;
      }
      a.updateScene({ elements: [...current, ...els] });
      a.scrollToContent(els, { fitToContent: true, animate: true });
      setEmpty(false);
      const all = a.getSceneElementsIncludingDeleted();
      seen.current = true;
      last.current = boardSignature(all);
      if (editable && onChange) onChange({ type: "board", elements: liveElements(all) });
    },
    [content, editable, onChange, storedCount]
  );

  const handle = useCallback(
    (elements: readonly unknown[]) => {
      const sig = boardSignature(elements);
      if (api.current) {
        const n = selectedTexts(api.current).length;
        setTaskable((p) => (p === n ? p : n));
        const sel = api.current.getAppState().selectedElementIds;
        const v = (elements as VEl[]).filter((e) => sel[e.id] && votable(e)).length;
        setVotableSel((p) => (p === v ? p : v));
        const hv = voteCounts(elements as VEl[]).size > 0;
        setHasVotes((p) => (p === hv ? p : hv));
      }
      if (!placed.current && content?.pending?.length && api.current && liveElements(elements).length >= storedCount) {
        void placePending(api.current);
      }
      if (!seen.current) {
        seen.current = true;
        last.current = sig;
        return;
      }
      if (!editable || !onChange) return;
      if (sig === last.current) return;
      last.current = sig;
      setEmpty(liveElements(elements).length === 0);
      onChange({ type: "board", elements: liveElements(elements) });
    },
    [editable, onChange, content, storedCount, placePending]
  );

  /** Add elements around the middle of what the user is looking at, then bring them into view. */
  async function insert(make: (x: number, y: number) => Skeleton[], w: number, h: number, intoFreeSpace = false) {
    const a = api.current;
    if (!a) return;
    const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
    const s = a.getAppState();
    const cx = -s.scrollX + s.width / 2 / s.zoom.value;
    const cy = -s.scrollY + s.height / 2 / s.zoom.value;
    // Templates go into free space to the right of what's there (never on top of it), like Miro.
    const existing = liveElements(a.getSceneElementsIncludingDeleted());
    const at = intoFreeSpace && existing.length ? rightOfContent(existing) : { x: cx - w / 2, y: cy - h / 2 };
    const els = convertToExcalidrawElements(make(at.x, at.y) as never);
    a.updateScene({ elements: [...a.getSceneElementsIncludingDeleted(), ...els] });
    a.scrollToContent(els, { fitToContent: els.length > 1, animate: true });
    setEmpty(false);
  }

  const addSticky = (color: StickyColor) => void insert((x, y) => [sticky(x, y, color)], STICKY_SIZE, STICKY_SIZE);
  const addTemplate = (id: TemplateId) => void insert((x, y) => template(id, x, y), 700, 600, true);

  async function vote() {
    const a = api.current;
    if (!a) return;
    const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
    const { elements, create } = addVotes(a.getSceneElementsIncludingDeleted() as VEl[], a.getAppState().selectedElementIds);
    const badges = create.length ? convertToExcalidrawElements(create as never) : [];
    a.updateScene({ elements: [...elements, ...badges] });
  }

  function resetVotes() {
    const a = api.current;
    if (a) a.updateScene({ elements: clearVotes(a.getSceneElementsIncludingDeleted() as VEl[]) });
  }

  async function startTasks() {
    setMsg(null);
    if (!projects) {
      const r = await fetch("/api/projects").then((x) => (x.ok ? x.json() : { projects: [] })).catch(() => ({ projects: [] }));
      setProjects((r.projects ?? []).map((p: { id: string; title: string }) => ({ id: p.id, title: p.title })));
    }
    setPicking(true);
  }

  async function makeTasks(projectId: string) {
    const a = api.current;
    if (!a) return;
    const titles = selectedTexts(a);
    setPicking(false);
    let made = 0;
    for (const title of titles) {
      const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      }).catch(() => null);
      if (r?.ok) made++;
    }
    const name = projects?.find((p) => p.id === projectId)?.title ?? "the project";
    setMsg(
      made === titles.length
        ? { text: `Created ${made} task${made === 1 ? "" : "s"} in ${name}.`, href: `/tasks?projectId=${encodeURIComponent(projectId)}` }
        : { text: `Created ${made} of ${titles.length} tasks. Try the rest again.` }
    );
  }

  const sep = <span className="mx-0.5 h-5 w-px bg-line shrink-0" aria-hidden />;
  const toolBtn = "flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-panel-2 disabled:opacity-40 disabled:hover:bg-transparent shrink-0";

  return (
    <div
      ref={wrap}
      className={cn("relative overflow-hidden bg-panel", fullscreen ? "" : "rounded-xl border border-line")}
      style={{ height: fullscreen ? "100vh" : height }}
    >
      <Excalidraw
        excalidrawAPI={(a) => (api.current = a as unknown as Api)}
        initialData={{ elements: (content?.elements ?? []) as never[], appState: { viewBackgroundColor: "#ffffff" } }}
        viewModeEnabled={!editable}
        onChange={(elements) => handle(elements)}
        UIOptions={{ tools: { image: false }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: true } }}
      />

      {editable && empty && (
        <div className="absolute inset-x-0 top-1/3 z-10 flex justify-center pointer-events-none px-4">
          <div className="pointer-events-auto rounded-2xl border border-line bg-panel shadow-sm px-5 py-4 text-xs max-w-xl">
            <div className="font-medium mb-2">Start with a template</div>
            <div className="flex flex-wrap gap-2">
              {TEMPLATES.map((t) => (
                <button key={t.id} onClick={() => addTemplate(t.id)} className="px-2.5 py-1 rounded-lg bg-brass-soft text-brass hover:underline">
                  {t.label}
                </button>
              ))}
              <button onClick={() => setEmpty(false)} className="px-2.5 py-1 text-muted hover:text-ink-text">
                Blank board
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Miro-style floating toolbar, centred at the bottom of the canvas. */}
      <div className="absolute inset-x-3 bottom-[4.5rem] md:bottom-4 z-10 flex flex-col items-center gap-2 pointer-events-none">
        {msg && (
          <div role="status" className="pointer-events-auto rounded-lg bg-panel border border-line shadow-sm px-3 py-1.5 text-xs text-muted">
            {msg.text}{" "}
            {msg.href && (
              <Link href={msg.href} className="text-brass font-medium hover:underline">
                Open tasks
              </Link>
            )}
          </div>
        )}
        {templatesOpen && editable && (
          <div className="pointer-events-auto rounded-xl bg-panel border border-line shadow-sm p-2 grid grid-cols-2 sm:grid-cols-4 gap-1 text-xs">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  addTemplate(t.id);
                  setTemplatesOpen(false);
                }}
                className="px-3 py-2 rounded-lg hover:bg-panel-2 text-left"
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div className="pointer-events-auto max-w-full rounded-2xl bg-panel border border-line shadow-sm px-1.5 py-1 flex items-center gap-0.5 text-xs overflow-x-auto scroll-thin">
          {editable && (
            <>
              <span className="flex items-center gap-1 px-1 text-muted shrink-0" title="Sticky notes">
                <StickyNote className="w-3.5 h-3.5" strokeWidth={1.75} />
              </span>
              {(Object.keys(STICKY_COLORS) as StickyColor[]).map((c) => (
                <button
                  key={c}
                  onClick={() => addSticky(c)}
                  aria-label={`Add a ${c} sticky note`}
                  title={`Add a ${c} sticky note`}
                  className="w-6 h-6 rounded-md border border-line hover:scale-110 transition-transform shrink-0"
                  style={{ background: STICKY_COLORS[c] }}
                />
              ))}
              {sep}
              <button onClick={() => setTemplatesOpen((o) => !o)} aria-expanded={templatesOpen} className={cn(toolBtn, templatesOpen && "bg-brass-soft text-brass")}>
                <LayoutTemplate className="w-3.5 h-3.5" strokeWidth={1.75} />
                Templates
              </button>
              {sep}
              <button
                onClick={() => void vote()}
                disabled={votableSel === 0}
                title="Select stickies or shapes, then add a vote to each"
                className={toolBtn}
              >
                <ThumbsUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                Vote
              </button>
              {hasVotes && (
                <button onClick={resetVotes} className={cn(toolBtn, "text-muted")}>
                  Clear votes
                </button>
              )}
              {sep}
              <BoardTimer />
              {sep}
              <button
                onClick={() => void startTasks()}
                disabled={taskable === 0}
                title="Select stickies with text, then turn them into tasks"
                className={toolBtn}
              >
                <ListPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
                {taskable > 1 ? `Make ${taskable} tasks` : "Make task"}
              </button>
              {picking && projects && (
                <select
                  autoFocus
                  defaultValue=""
                  onChange={(e) => e.target.value && void makeTasks(e.target.value)}
                  onBlur={() => setPicking(false)}
                  aria-label="Project for the new tasks"
                  className="bg-panel-2 border border-line rounded-lg px-2 py-1 text-xs shrink-0"
                >
                  <option value="">{projects.length ? "Choose a project…" : "No projects yet"}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              )}
              {sep}
            </>
          )}
          <button onClick={() => void toggleFullscreen()} className={toolBtn} title={fullscreen ? "Exit full screen (Esc)" : "Full screen"}>
            {fullscreen ? <Minimize2 className="w-4 h-4" strokeWidth={1.75} /> : <Maximize2 className="w-4 h-4" strokeWidth={1.75} />}
            <span className="sr-only">{fullscreen ? "Exit full screen" : "Full screen"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** A countdown for timed sessions (on this screen only; boards aren't live yet). */
function BoardTimer() {
  const [left, setLeft] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    if (left === null) return;
    if (left <= 0) {
      setLeft(null);
      setDone(true);
      return;
    }
    const t = setTimeout(() => setLeft((l) => (l === null ? null : l - 1)), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  const btn = "flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-panel-2 shrink-0";
  if (left !== null)
    return (
      <button onClick={() => setLeft(null)} className={btn} title="Stop the timer">
        <Timer className="w-3.5 h-3.5 text-brass" strokeWidth={1.75} />
        <span className="font-medium tabular-nums" role="timer" aria-live="off">{mmss(left)}</span>
      </button>
    );
  if (choosing)
    return (
      <span className="flex items-center gap-0.5 shrink-0">
        {[5, 10, 15].map((m) => (
          <button
            key={m}
            onClick={() => {
              setDone(false);
              setChoosing(false);
              setLeft(m * 60);
            }}
            className="px-1.5 py-1 rounded-md hover:bg-panel-2"
            title={`Start a ${m}-minute timer`}
          >
            {m}m
          </button>
        ))}
      </span>
    );
  return (
    <button onClick={() => setChoosing(true)} className={btn} title="Timer">
      <Timer className="w-3.5 h-3.5" strokeWidth={1.75} />
      {done ? <span role="status" className="text-brass font-medium">Time&apos;s up</span> : "Timer"}
    </button>
  );
}
