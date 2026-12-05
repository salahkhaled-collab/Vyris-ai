"use client";

// Rich-text docs and notes (ADR 0003, increment 2): search, project filter, create.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FilePlus2, FileText, Lock, NotebookPen,
  PenTool, Search, Users } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { createDoc, docTitle, docsQuery, timeAgo, type DocKind, type DocListItem } from "@/lib/doc-editor";

/** boardsOnly: the Whiteboards page (same list, boards only, only "New board"). */
export function DocsList({ student, boardsOnly = false }: { student: boolean; boardsOnly?: boolean }) {
  const router = useRouter();
  const [docs, setDocs] = useState<DocListItem[] | null>(null);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [q, setQ] = useState("");
  const [projectId, setProjectId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState<DocKind | null>(null);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setProjects(d?.projects ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      fetch(docsQuery(projectId, q))
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then((d) => {
          if (!active) return;
          // shortcut: filters the newest 200 docs on the client; add ?kind= to the API if boards get buried.
          setDocs((d.docs ?? []).filter((x: DocListItem) => !boardsOnly || x.kind === "BOARD"));
          setError(null);
        })
        .catch(() => active && setError("Couldn't load your documents. Refresh to try again."));
    }, q ? 300 : 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q, projectId, boardsOnly]);

  async function create(kind: DocKind) {
    setCreating(kind);
    setError(null);
    try {
      const id = await createDoc(projectId ? { kind, projectId, visibility: "PROJECT" } : { kind });
      router.push(`/docs/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the document.");
      setCreating(null);
    }
  }

  const filtered = q || projectId;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[12rem]">
          <span className="sr-only">Search documents</span>
          <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.75} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={student ? "Search notes..." : "Search docs..."}
            dir="auto"
            className="w-full bg-panel border border-line rounded-lg pl-9 pr-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass"
          />
        </label>
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          aria-label="Filter by project"
          className="bg-panel border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brass max-w-[14rem]"
        >
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        {!boardsOnly && (
        <>
        <button
          onClick={() => void create("DOC")}
          disabled={!!creating}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-brass text-white disabled:opacity-60"
        >
          <FilePlus2 className="w-4 h-4" strokeWidth={2} />
          {creating === "DOC" ? "Creating..." : "New doc"}
        </button>
        <button
          onClick={() => void create("NOTE")}
          disabled={!!creating}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-panel-2 disabled:opacity-60"
        >
          <NotebookPen className="w-4 h-4" strokeWidth={2} />
          {creating === "NOTE" ? "Creating..." : "New note"}
        </button>
        </>
        )}
        <button
          onClick={() => void create("BOARD")}
          disabled={!!creating}
          className={cn("flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-60", boardsOnly ? "bg-brass text-white" : "bg-panel-2")}
        >
          <PenTool className="w-4 h-4" strokeWidth={2} />
          {creating === "BOARD" ? "Creating..." : "New board"}
        </button>
      </div>

      {error && (
        <div className="text-xs text-red-500" role="alert">
          {error}
        </div>
      )}

      {!docs && !error && <div className="text-sm text-muted py-8 text-center">Loading...</div>}

      {docs && docs.length === 0 && (
        <Panel className="p-10 text-center">
          <FileText className="w-8 h-8 text-muted mx-auto mb-3" strokeWidth={1.5} />
          <div className="text-sm font-medium mb-1">{filtered ? "Nothing matches" : boardsOnly ? "No boards yet" : student ? "No notes yet" : "No docs yet"}</div>
          <div className="text-xs text-muted">
            {filtered ? "Try another search or project." : boardsOnly ? "Start a board for brainstorms, retros and plans. Only you see it until you share it with a project." : "Start a doc or a quick note. Only you see it until you share it with a project."}
          </div>
        </Panel>
      )}

      {docs && docs.length > 0 && (
        <Panel className="overflow-hidden">
          <ul className="divide-y divide-line">
            {docs.map((d) => (
              <li key={d.id}>
                <Link href={`/docs/${d.id}`} className="flex items-start gap-4 px-6 py-4 hover:bg-panel-2/50 transition-colors">
                  <div className="shrink-0 rounded-lg p-2 bg-panel-2 text-muted">
                    {d.kind === "NOTE" ? <NotebookPen className="w-4 h-4" strokeWidth={1.75} /> : d.kind === "BOARD" ? <PenTool className="w-4 h-4" strokeWidth={1.75} /> : <FileText className="w-4 h-4" strokeWidth={1.75} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span dir="auto" className="text-sm font-medium truncate">
                        {docTitle(d)}
                      </span>
                      {d.project && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-brass-soft text-brass truncate max-w-[12rem]">{d.project.title}</span>
                      )}
                      <span className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-panel-2 text-muted">
                        {d.visibility === "PRIVATE" ? <Lock className="w-3 h-3" strokeWidth={1.75} /> : <Users className="w-3 h-3" strokeWidth={1.75} />}
                        {d.visibility === "PRIVATE" ? "Private" : "Shared"}
                      </span>
                    </div>
                    <div className="text-xs text-muted mt-0.5">
                      {d.owner.name ?? "Unknown"} · edited {timeAgo(d.updatedAt)}
                    </div>
                    {d.preview && (
                      <div dir="auto" className="text-xs text-muted mt-1 line-clamp-2">
                        {d.preview}
                      </div>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
