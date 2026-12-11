import { NextResponse } from "next/server";
import { studyScope } from "@/lib/study-server";
import { syncStudyCalendar } from "@/lib/study-calendar";

export const maxDuration = 60;

export async function POST() {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  return NextResponse.json(await syncStudyCalendar(scope));
}
