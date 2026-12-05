"use client";

import { Topbar } from "@/components/layout/Topbar";
import { DocsList } from "@/components/docs/DocsList";
import { useUser } from "@/lib/user-context";

/** Whiteboards: the boards from Documents, on their own page in the menu. */
export default function BoardsPage() {
  const { workspace } = useUser();
  const student = workspace?.mode === "STUDENT";
  return (
    <>
      <Topbar eyebrow={student ? "Study" : "Intelligence"} title="Whiteboards" />
      <main className="flex-1 overflow-y-auto scroll-thin px-6 lg:px-10 py-8">
        <DocsList student={student} boardsOnly />
      </main>
    </>
  );
}
