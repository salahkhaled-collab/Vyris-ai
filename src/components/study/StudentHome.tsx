"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, Plus } from "lucide-react";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { useGreeting } from "@/components/dashboard/TodayView";
import { DeadlinesCard, type StudyAssignment } from "@/components/dashboard/DeadlinesCard";
import { WeekPlan } from "@/components/study/WeekPlan";
import { MyTasksBody, TeamActivityBody } from "@/components/dashboard/OverviewCards";

interface CourseSummary {
  id: string;
  name: string;
  code: string | null;
  openAssignments: number;
}

/** Home in a Student workspace: deadlines, today's plan, the week, courses. No work widgets. */
export function StudentHome() {
  const hello = useGreeting();
  const [assignments, setAssignments] = useState<StudyAssignment[] | null>(null);
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const get = (url: string) =>
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      });
    Promise.all([get("/api/assignments"), get("/api/courses")])
      .then(([a, c]) => {
        setAssignments(a.assignments ?? []);
        setCourses(c.courses ?? []);
      })
      .catch(() => setFailed(true));
  }, []);

  const empty = assignments !== null && courses !== null && assignments.length === 0 && courses.length === 0;

  return (
    <>
      <Topbar eyebrow={hello.date} title={hello.title} />
      <main className="flex-1 overflow-y-auto scroll-thin px-4 lg:px-10 pt-4 pb-8 lg:py-6 space-y-4">
        {failed && (
          <div className="text-sm text-red-500" role="alert">
            Couldn&apos;t load your study data. Refresh to try again.
          </div>
        )}

        {empty ? (
          <Panel className="p-8 text-center">
            <BookOpen className="w-6 h-6 text-brass mx-auto mb-2" strokeWidth={1.75} />
            <div className="font-display text-lg mb-1">Set up your term</div>
            <p className="text-xs text-muted mb-4">
              Add your courses, then each assignment with its due date. Vyris plans your study time and reminds you each morning.
            </p>
            <Link href="/study" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-brass text-white">
              <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              Add courses and assignments
            </Link>
          </Panel>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
            <div className="space-y-4">
              <DeadlinesCard assignments={failed ? [] : assignments} />
              {assignments && <WeekPlan assignments={assignments} />}
            </div>
            <div className="space-y-4">
              <Panel className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-lg">My tasks</h3>
                  <Link href="/tasks" className="text-xs text-brass font-medium hover:underline">All tasks →</Link>
                </div>
                <MyTasksBody limit={5} />
              </Panel>
              <Panel className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-lg">Group activity</h3>
                  <Link href="/activity" className="text-xs text-brass font-medium hover:underline">All activity →</Link>
                </div>
                <TeamActivityBody limit={5} />
              </Panel>
              <Panel className="overflow-hidden">
                <div className="px-5 py-3 border-b border-line flex items-center justify-between">
                  <h3 className="font-display text-lg">Courses</h3>
                  <Link href="/study" className="text-xs text-brass font-medium hover:underline">
                    Manage →
                  </Link>
                </div>
                {courses === null ? (
                  <p className="px-5 py-3 text-xs text-muted">{failed ? "Couldn't load courses." : "Loading..."}</p>
                ) : courses.length === 0 ? (
                  <p className="px-5 py-3 text-xs text-muted">
                    No courses yet.{" "}
                    <Link href="/study" className="text-brass font-medium hover:underline">
                      Add one →
                    </Link>
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {courses.map((c) => (
                      <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-3">
                        <span dir="auto" className="text-sm truncate">
                          {c.name}
                          {c.code && <span className="text-xs text-muted ms-2">{c.code}</span>}
                        </span>
                        <span className="text-xs text-muted shrink-0">{c.openAssignments} open</span>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
