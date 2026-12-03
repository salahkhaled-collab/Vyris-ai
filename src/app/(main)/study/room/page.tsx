"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { browserZone, dueDate, relativeDue, type StudyAssignment } from "@/components/dashboard/DeadlinesCard";
import { BOOK_COLORS, roomLayout } from "@/lib/study-room";
import { DUE_GROUP_LABELS } from "@/lib/study";

// three.js loads only here, in the browser.
const StudyRoomScene = dynamic(() => import("@/components/study/StudyRoomScene"), {
  ssr: false,
  loading: () => <div className="h-full grid place-items-center text-sm text-muted">Loading 3D room...</div>,
});

interface Course {
  id: string;
  name: string;
  code: string | null;
}

export default function StudyRoomPage() {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [assignments, setAssignments] = useState<StudyAssignment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const get = (url: string) =>
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      });
    Promise.all([get("/api/courses"), get("/api/assignments")])
      .then(([c, a]) => {
        setCourses(c.courses ?? []);
        setAssignments(a.assignments ?? []);
      })
      .catch(() => setError("Couldn't load your courses. Refresh to try again."));
  }, []);

  const desks = courses ? roomLayout(courses, assignments, new Date(), browserZone()) : [];
  const selected = assignments.find((a) => a.id === selectedId) ?? null;
  const openCount = assignments.filter((a) => !a.doneAt).length;

  async function markDone(a: StudyAssignment) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/assignments/${a.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? "Couldn't save. Try again.");
      setAssignments((prev) => prev.map((x) => (x.id === a.id ? data : x)));
      setSelectedId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Topbar eyebrow="Study" title="3D room" statusText={courses ? `${openCount} open` : undefined} />
      <main className="flex-1 relative min-h-0">
        {error && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 text-sm text-red-500 bg-panel border border-line rounded-lg px-3 py-2" role="alert">
            {error}
          </div>
        )}

        {courses && desks.length === 0 ? (
          <div className="h-full grid place-items-center px-4">
            <Panel className="p-8 text-center max-w-sm">
              <div className="font-display text-lg mb-1">Your room is empty</div>
              <p className="text-xs text-muted mb-4">Add courses and assignments, and each course becomes a desk with its work stacked on it.</p>
              <Link href="/study" className="inline-flex px-4 py-2 rounded-lg text-xs font-medium bg-brass text-white">
                Go to Study
              </Link>
            </Panel>
          </div>
        ) : (
          <div className="absolute inset-0">
            {courses && <StudyRoomScene desks={desks} selectedId={selectedId} onSelect={setSelectedId} />}
          </div>
        )}

        {courses && desks.length > 0 && (
          <div className="absolute top-3 left-3 z-10 rounded-xl border border-line bg-panel/90 px-3 py-2 text-xs space-y-1" aria-label="Book colours">
            {(Object.keys(BOOK_COLORS) as (keyof typeof BOOK_COLORS)[]).map((g) => (
              <div key={g} className="flex items-center gap-2">
                <span className="inline-block w-3 h-3 rounded-sm" style={{ background: BOOK_COLORS[g] }} />
                {DUE_GROUP_LABELS[g]}
              </div>
            ))}
            <div className="text-muted pt-1">Drag to look around. Click a book.</div>
            <Link href="/study" className="block text-brass font-medium hover:underline">
              List view →
            </Link>
          </div>
        )}

        {selected && (
          <Panel className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(92%,24rem)] p-4" role="dialog" aria-label="Assignment">
            <div dir="auto" className="text-sm font-medium">
              {selected.title}
            </div>
            <div className="text-xs text-muted mt-0.5">
              {selected.course ? `${selected.course.code || selected.course.name} · ` : ""}
              {relativeDue(selected.dueAt, new Date())} · {dueDate(selected.dueAt)}
            </div>
            {selected.notes && (
              <div dir="auto" className="text-xs text-muted mt-2 whitespace-pre-line line-clamp-3">
                {selected.notes}
              </div>
            )}
            <div className="flex items-center gap-3 mt-3">
              <button
                onClick={() => void markDone(selected)}
                disabled={saving}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
              >
                {saving ? "Saving..." : "Mark done"}
              </button>
              <button onClick={() => setSelectedId(null)} className="text-xs text-muted hover:text-ink-text">
                Close
              </button>
            </div>
          </Panel>
        )}
      </main>
    </>
  );
}
