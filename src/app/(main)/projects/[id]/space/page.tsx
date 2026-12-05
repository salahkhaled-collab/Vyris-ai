"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, STATUS_ORDER, cardKey, type TaskStatus } from "@/lib/spaces/layout";
import type { CanvasCard } from "@/components/spaces/SpaceCanvas";
import { STATUS_COLOR } from "@/lib/spaces/colors";
import { minimapProjector, neighbours } from "@/lib/spaces/links";

// three.js loads only here, in the browser.
const SpaceCanvas = dynamic(() => import("@/components/spaces/SpaceCanvas"), {
  ssr: false,
  loading: () => <div className="h-full grid place-items-center text-sm text-muted">Loading 3D space...</div>,
});

interface SpaceTask {
  id: string;
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  blockedReason: string | null;
  assignee: { id: string; name: string | null } | null;
  owner: { id: string; name: string | null };
}
interface SpaceFile {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}
interface SpaceDoc {
  id: string;
  title: string;
  kind: "DOC" | "NOTE" | "BOARD";
  updatedAt: string;
}
interface SpaceData {
  project: { id: string; title: string };
  tasks: SpaceTask[];
  files: SpaceFile[];
  /** Absent from older API versions. */
  docs?: SpaceDoc[];
  cards: { key: string; kind: "TASK" | "FILE" | "DOC"; refId: string; x: number; y: number }[];
  /** Connections; absent from older API versions. */
  links?: { id: string; fromKey: string; toKey: string }[];
}

const fmtDue = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null;
const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const docName = (d: SpaceDoc) => d.title.trim() || "Untitled";
const who = (t: SpaceTask) => (t.assignee ?? t.owner).name ?? "Unassigned";

export default function ProjectSpacePage({ params }: { params: { id: string } }) {
  const [data, setData] = useState<SpaceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [saving, setSaving] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`/api/spaces/${encodeURIComponent(params.id)}`)
      .then(async (r) => {
        if (r.status === 404) throw new Error("This project doesn't exist or isn't shared with you.");
        if (!r.ok) throw new Error("Couldn't load the space. Refresh to try again.");
        return r.json();
      })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [params.id]);

  const tasks = new Map((data?.tasks ?? []).map((t) => [cardKey("TASK", t.id), t]));
  const files = new Map((data?.files ?? []).map((f) => [cardKey("FILE", f.id), f]));
  const docList = data?.docs ?? [];
  const docs = new Map(docList.map((d) => [cardKey("DOC", d.id), d]));

  const canvasCards: CanvasCard[] = (data?.cards ?? []).flatMap((c) => {
    const t = tasks.get(c.key);
    if (t) {
      const due = fmtDue(t.dueDate);
      return [{ key: c.key, x: c.x, y: c.y, title: t.title, subtitle: [who(t), due && `due ${due}`].filter(Boolean).join(" · "), color: STATUS_COLOR[t.status], done: t.status === "DONE" }];
    }
    const f = files.get(c.key);
    if (f) return [{ key: c.key, x: c.x, y: c.y, title: f.filename, subtitle: `File · ${fmtSize(f.sizeBytes)}`, color: STATUS_COLOR.FILE }];
    const d = docs.get(c.key);
    return d ? [{ key: c.key, x: c.x, y: c.y, title: docName(d), subtitle: `Doc · edited ${fmtDue(d.updatedAt)}`, color: STATUS_COLOR.DOC }] : [];
  });

  const select = useCallback(
    (key: string | null, fly = false) => {
      setSelected(key);
      const c = data?.cards.find((x) => x.key === key);
      if (fly && c) setFocus([c.x, c.y]);
    },
    [data]
  );

  const links = data?.links ?? [];
  const nameOf = (key: string) => {
    const t = tasks.get(key);
    if (t) return t.title;
    const f = files.get(key);
    if (f) return f.filename;
    const d = docs.get(key);
    return d ? docName(d) : "Item";
  };

  async function connect(a: string, b: string) {
    setError(null);
    const res = await fetch(`/api/spaces/${encodeURIComponent(params.id)}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ a, b }),
    }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    if (!res?.ok || !body?.link) return setError(body?.message ?? "Couldn't connect those items.");
    setData((d) => (d ? { ...d, links: [...(d.links ?? []).filter((l) => l.id !== body.link.id), body.link] } : d));
  }

  async function disconnect(id: string) {
    setError(null);
    const res = await fetch(`/api/spaces/${encodeURIComponent(params.id)}/links?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError("Couldn't remove that connection.");
    setData((d) => (d ? { ...d, links: (d.links ?? []).filter((l) => l.id !== id) } : d));
  }

  async function move(key: string, x: number, y: number) {
    if (!data) return;
    const card = data.cards.find((c) => c.key === key);
    if (!card) return;
    const before = { x: card.x, y: card.y };
    setData({ ...data, cards: data.cards.map((c) => (c.key === key ? { ...c, x, y } : c)) });
    try {
      const res = await fetch(`/api/spaces/${encodeURIComponent(params.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: card.kind, refId: card.refId, x, y }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setData((d) => (d ? { ...d, cards: d.cards.map((c) => (c.key === key ? { ...c, ...before } : c)) } : d));
      setError("Couldn't save where you moved that card. Try again.");
    }
  }

  async function setStatus(task: SpaceTask, status: TaskStatus) {
    if (!data || task.status === status) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Couldn't update the task.");
      setData((d) => (d ? { ...d, tasks: d.tasks.map((t) => (t.id === task.id ? { ...t, status, blockedReason: body.blockedReason ?? null } : t)) } : d));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update the task.");
    } finally {
      setSaving(false);
    }
  }

  // Keyboard: arrow keys move through the list; Enter/Space flies to the card.
  const order = data ? [...STATUS_ORDER.flatMap((s) => data.tasks.filter((t) => t.status === s).map((t) => cardKey("TASK", t.id))), ...data.files.map((f) => cardKey("FILE", f.id)), ...docList.map((d) => cardKey("DOC", d.id))] : [];
  function onListKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = selected ? order.indexOf(selected) : -1;
    const next = order[Math.max(0, Math.min(order.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (next) {
      select(next, true);
      listRef.current?.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(next)}"]`)?.focus();
    }
  }

  const selTask = selected ? tasks.get(selected) : undefined;
  const selFile = selected ? files.get(selected) : undefined;
  const selDoc = selected ? docs.get(selected) : undefined;
  const empty = data && data.tasks.length === 0 && data.files.length === 0 && docList.length === 0;

  return (
    <>
      <Topbar
        eyebrow="Project space"
        title={data?.project.title ?? "Space"}
        statusText={data ? `${data.tasks.length} tasks · ${data.files.length} files${docList.length ? ` · ${docList.length} docs` : ""}` : undefined}
      />
      <main className="flex-1 min-h-0 flex !pb-0">
        {/* Item list: the keyboard and screen-reader way through the space. */}
        <div
          ref={listRef}
          onKeyDown={onListKey}
          className="hidden md:block w-60 shrink-0 border-r border-line bg-panel overflow-y-auto scroll-thin"
          aria-label="Items in this space"
        >
          <div className="px-4 py-3 border-b border-line flex items-center justify-between">
            <span className="text-xs font-medium">Items</span>
            <Link href={`/projects#project-${encodeURIComponent(params.id)}`} className="text-[11px] text-brass font-medium hover:underline">
              2D view
            </Link>
          </div>
          {data &&
            STATUS_ORDER.map((s) => {
              const list = data.tasks.filter((t) => t.status === s);
              if (list.length === 0) return null;
              return (
                <div key={s} className="py-2">
                  <div className="px-4 text-[10px] uppercase tracking-[0.14em] text-muted mb-1">{STATUS_LABELS[s]}</div>
                  {list.map((t) => {
                    const k = cardKey("TASK", t.id);
                    return (
                      <button
                        key={k}
                        data-key={k}
                        onClick={() => select(k, true)}
                        aria-pressed={selected === k}
                        dir="auto"
                        className={cn("w-full text-left px-4 py-1.5 text-xs truncate", selected === k ? "bg-brass-soft text-brass" : "hover:bg-panel-2")}
                      >
                        {t.title}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          {data && data.files.length > 0 && (
            <div className="py-2">
              <div className="px-4 text-[10px] uppercase tracking-[0.14em] text-muted mb-1">Files</div>
              {data.files.map((f) => {
                const k = cardKey("FILE", f.id);
                return (
                  <button
                    key={k}
                    data-key={k}
                    onClick={() => select(k, true)}
                    aria-pressed={selected === k}
                    dir="auto"
                    className={cn("w-full text-left px-4 py-1.5 text-xs truncate", selected === k ? "bg-brass-soft text-brass" : "hover:bg-panel-2")}
                  >
                    {f.filename}
                  </button>
                );
              })}
            </div>
          )}
          {docList.length > 0 && (
            <div className="py-2">
              <div className="px-4 text-[10px] uppercase tracking-[0.14em] text-muted mb-1">Docs</div>
              {docList.map((d) => {
                const k = cardKey("DOC", d.id);
                return (
                  <button
                    key={k}
                    data-key={k}
                    onClick={() => select(k, true)}
                    aria-pressed={selected === k}
                    dir="auto"
                    className={cn("w-full text-left px-4 py-1.5 text-xs truncate", selected === k ? "bg-brass-soft text-brass" : "hover:bg-panel-2")}
                  >
                    {docName(d)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex-1 relative min-w-0">
          {error && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 text-sm text-red-500 bg-panel border border-line rounded-lg px-3 py-2" role="alert">
              {error}
            </div>
          )}
          {!data && !error && <div className="h-full grid place-items-center text-sm text-muted">Loading...</div>}
          {empty && (
            <div className="h-full grid place-items-center px-4">
              <Panel className="p-8 text-center max-w-sm">
                <div className="font-display text-lg mb-1">Nothing in this space yet</div>
                <p className="text-xs text-muted mb-4">Add tasks, files or docs to the project and they appear here as cards you can arrange.</p>
                <Link href={`/projects#project-${encodeURIComponent(params.id)}`} className="inline-flex px-4 py-2 rounded-lg text-xs font-medium bg-brass text-white">
                  Back to the project
                </Link>
              </Panel>
            </div>
          )}
          {data && !empty && (
            <div className="absolute inset-0">
              <SpaceCanvas
                cards={canvasCards}
                hasFiles={data.files.length > 0}
                hasDocs={docList.length > 0}
                selectedKey={selected}
                links={links.map((l) => ({ id: l.id, a: l.fromKey, b: l.toKey }))}
                focus={focus}
                onSelect={(k) => select(k)}
                onMove={move}
              />
            </div>
          )}
          {data && !empty && (
            <div className="absolute bottom-3 left-3 z-10 rounded-xl border border-line bg-panel/90 px-3 py-2 text-[11px] text-muted">
              Drag a card to move it · drag the floor to pan · scroll to zoom
              <Link href={`/projects#project-${encodeURIComponent(params.id)}`} className="md:hidden block text-brass font-medium mt-1">
                2D view →
              </Link>
            </div>
          )}

          {data && !empty && (
            <Minimap
              cards={data.cards.map((c) => ({ key: c.key, x: c.x, y: c.y, color: canvasCards.find((k) => k.key === c.key)?.color ?? "#999" }))}
              links={links}
              selected={selected}
              onPick={(k) => select(k, true)}
            />
          )}

          {(selTask || selFile || selDoc) && (
            <Panel className="absolute top-3 right-3 z-20 w-[min(90%,20rem)] p-4" role="dialog" aria-label="Item details">
              {selTask && (
                <>
                  <div dir="auto" className="text-sm font-medium">{selTask.title}</div>
                  <div className="text-xs text-muted mt-1">
                    {who(selTask)}
                    {selTask.dueDate && ` · due ${fmtDue(selTask.dueDate)}`}
                  </div>
                  {selTask.status === "BLOCKED" && selTask.blockedReason && (
                    <div dir="auto" className="text-xs text-red-500 mt-2">Waiting on: {selTask.blockedReason}</div>
                  )}
                  <div className="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="Status">
                    {STATUS_ORDER.map((s) => (
                      <button
                        key={s}
                        onClick={() => void setStatus(selTask, s)}
                        disabled={saving}
                        aria-pressed={selTask.status === s}
                        className={cn(
                          "text-[11px] px-2.5 py-1 rounded-full border disabled:opacity-50",
                          selTask.status === s ? "bg-brass-soft text-brass border-brass" : "border-line text-muted hover:text-ink-text"
                        )}
                      >
                        {STATUS_LABELS[s]}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {selFile && (
                <>
                  <div dir="auto" className="text-sm font-medium break-words">{selFile.filename}</div>
                  <div className="text-xs text-muted mt-1">{fmtSize(selFile.sizeBytes)}</div>
                  <a href={`/api/documents/${selFile.id}`} className="inline-flex mt-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white">
                    Download
                  </a>
                </>
              )}
              {selDoc && (
                <>
                  <div dir="auto" className="text-sm font-medium break-words">{docName(selDoc)}</div>
                  <div className="text-xs text-muted mt-1">{selDoc.kind === "NOTE" ? "Note" : selDoc.kind === "BOARD" ? "Board" : "Doc"} · edited {fmtDue(selDoc.updatedAt)}</div>
                  <Link href={`/docs/${encodeURIComponent(selDoc.id)}`} className="inline-flex mt-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white">
                    Open
                  </Link>
                </>
              )}
              {selected && (
                <div className="mt-4 pt-3 border-t border-line">
                  <div className="text-[11px] uppercase tracking-[0.12em] text-muted mb-1.5">Connected to</div>
                  {links.filter((l) => l.fromKey === selected || l.toKey === selected).length === 0 && (
                    <p className="text-xs text-muted">Nothing yet.</p>
                  )}
                  <ul className="space-y-1">
                    {links
                      .filter((l) => l.fromKey === selected || l.toKey === selected)
                      .map((l) => {
                        const other = l.fromKey === selected ? l.toKey : l.fromKey;
                        return (
                          <li key={l.id} className="flex items-center gap-2 text-xs">
                            <button onClick={() => select(other, true)} dir="auto" className="flex-1 min-w-0 truncate text-left hover:text-brass">
                              {nameOf(other)}
                            </button>
                            <button onClick={() => void disconnect(l.id)} aria-label={`Remove the connection to ${nameOf(other)}`} className="text-muted hover:text-red-500">
                              ×
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                  <select
                    value=""
                    onChange={(e) => e.target.value && void connect(selected, e.target.value)}
                    aria-label="Connect to another item"
                    className="mt-2 w-full bg-panel-2 border border-line rounded-lg px-2 py-1.5 text-xs"
                  >
                    <option value="">Connect to…</option>
                    {(data?.cards ?? [])
                      .filter((c) => c.key !== selected && !neighbours(links, selected).includes(c.key))
                      .map((c) => (
                        <option key={c.key} value={c.key}>
                          {nameOf(c.key)}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <button onClick={() => select(null)} className="block mt-3 text-xs text-muted hover:text-ink-text">
                Close
              </button>
            </Panel>
          )}
        </div>
      </main>
    </>
  );
}

/** Overview of the whole space; click a dot to fly to that card. */
function Minimap({
  cards,
  links,
  selected,
  onPick,
}: {
  cards: { key: string; x: number; y: number; color: string }[];
  links: { id: string; fromKey: string; toKey: string }[];
  selected: string | null;
  onPick: (key: string) => void;
}) {
  const W = 168;
  const H = 112;
  const at = minimapProjector(cards, W, H);
  const pos = new Map(cards.map((c) => [c.key, at(c)]));
  return (
    <div className="hidden md:block absolute bottom-24 right-3 z-10 rounded-xl border border-line bg-panel/95 p-1.5 shadow-sm" aria-label="Minimap">
      <svg width={W} height={H} role="img" aria-label="Map of the space">
        {links.map((l) => {
          const a = pos.get(l.fromKey);
          const b = pos.get(l.toKey);
          return a && b ? <line key={l.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#6e2f3a" strokeOpacity={0.35} /> : null;
        })}
        {cards.map((c) => {
          const p = pos.get(c.key)!;
          const on = c.key === selected;
          return (
            <rect
              key={c.key}
              x={p.x - 6}
              y={p.y - 2.5}
              width={12}
              height={5}
              rx={1.5}
              fill={c.color}
              stroke={on ? "#6e2f3a" : "none"}
              strokeWidth={on ? 1.5 : 0}
              className="cursor-pointer"
              onClick={() => onPick(c.key)}
            >
              <title>Go to this card</title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}
