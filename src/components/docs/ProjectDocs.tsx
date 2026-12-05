"use client";

// A project's docs, shown inside the expanded project on /projects.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Plus } from "lucide-react";
import { createDoc, docTitle, docsQuery, timeAgo, type DocListItem } from "@/lib/doc-editor";

export function ProjectDocs({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [docs, setDocs] = useState<DocListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(docsQuery(projectId))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => active && setDocs(d?.docs ?? []))
      .catch(() => active && setDocs([]));
    return () => {
      active = false;
    };
  }, [projectId]);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      router.push(`/docs/${await createDoc({ kind: "DOC", projectId, visibility: "PROJECT" })}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the document.");
      setCreating(false);
    }
  }

  return (
    <div className="px-5 py-3 border-t border-line">
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-[11px] uppercase tracking-[0.14em] text-muted">Docs</h4>
        <button onClick={() => void create()} disabled={creating} className="flex items-center gap-1 text-[11px] text-brass font-medium hover:underline disabled:opacity-60">
          <Plus className="w-3 h-3" strokeWidth={2} />
          {creating ? "Creating..." : "New doc"}
        </button>
      </div>
      {error && (
        <div role="alert" className="text-xs text-red-500 mb-1">
          {error}
        </div>
      )}
      {docs === null && <p className="text-xs text-muted">Loading...</p>}
      {docs?.length === 0 && <p className="text-xs text-muted">No docs in this project yet.</p>}
      {docs && docs.length > 0 && (
        <ul className="space-y-1">
          {docs.map((d) => (
            <li key={d.id}>
              <Link href={`/docs/${d.id}`} className="flex items-center gap-2 text-sm group">
                <FileText className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={1.75} />
                <span dir="auto" className="truncate group-hover:underline">
                  {docTitle(d)}
                </span>
                <span className="text-xs text-muted shrink-0">· {timeAgo(d.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
