import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace } from "@/lib/workspace";
import { safeTimeZone } from "@/lib/calendar";
import { Role, WorkspaceType } from "@prisma/client";
import { isValidLayout } from "@/lib/dashboard-layout";
import { cleanOnboardingAnswers } from "@/lib/onboarding";
import { isOutlookConfigured } from "@/lib/microsoft";

const VALID_ROLES: Role[] = ["CEO", "FOUNDER", "EXECUTIVE", "MANAGER", "OTHER"];
const VALID_WORKSPACES: WorkspaceType[] = ["PERSONAL", "TEAM"];

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // Resolve the workspace first: for a brand-new account this creates it and
  // fills in the cached workspaceType read just below.
  const ws = await getActiveWorkspace(session.user.id);
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, workspaceType: true, onboarded: true, dashboardLayout: true, timeZone: true, onboardingAnswers: true },
  });

  return NextResponse.json({
    ...user,
    outlookAvailable: isOutlookConfigured(),
    workspace: { id: ws.workspaceId, name: ws.name, mode: ws.mode, isTeam: ws.isTeam, role: ws.role },
  });
}

interface ProfilePatchBody {
  role?: Role;
  workspaceType?: WorkspaceType;
  onboarded?: boolean;
  dashboardLayout?: string[];
  timeZone?: string;
  onboardingAnswers?: Record<string, string>;
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  let body: ProfilePatchBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const data: ProfilePatchBody = {};

  if (body.role !== undefined) {
    if (!VALID_ROLES.includes(body.role)) {
      return NextResponse.json({ error: "invalid_role" }, { status: 400 });
    }
    data.role = body.role;
  }

  if (body.workspaceType !== undefined) {
    if (!VALID_WORKSPACES.includes(body.workspaceType)) {
      return NextResponse.json({ error: "invalid_workspace_type" }, { status: 400 });
    }
    data.workspaceType = body.workspaceType;

    // Choosing "team" turns the active workspace into a team workspace (it
    // already has its own team behind it). Choosing "personal" leaves an
    // existing team as it is, exactly as before workspaces.
    if (body.workspaceType === "TEAM") {
      const ws = await getActiveWorkspace(session.user.id);
      if (!ws.isTeam && ws.role !== "OWNER" && ws.role !== "ADMIN") {
        return NextResponse.json(
          { error: "forbidden", message: "Only the workspace owner or an admin can turn it into a team." },
          { status: 403 }
        );
      }
      if (!ws.isTeam) {
        const updated = await prisma.workspace.update({
          where: { id: ws.workspaceId },
          data: { isTeam: true },
          select: { teamId: true },
        });
        await prisma.user.update({
          where: { id: session.user.id },
          data: { teamId: updated.teamId },
        });
      }
    }
  }

  if (body.onboardingAnswers !== undefined) {
    const answers = cleanOnboardingAnswers(body.onboardingAnswers);
    if (!answers) {
      return NextResponse.json({ error: "invalid_onboarding_answers" }, { status: 400 });
    }
    data.onboardingAnswers = answers;

    // During sign-up only, "I'm a student" makes the first workspace a Student
    // one. Never flips a workspace later, or one shared with a team.
    const current = await prisma.user.findUnique({ where: { id: session.user.id }, select: { onboarded: true } });
    if (!current?.onboarded && (answers.use === "student" || answers.use === "work")) {
      const ws = await getActiveWorkspace(session.user.id);
      if (ws.role === "OWNER" && !ws.isTeam) {
        await prisma.workspace.update({
          where: { id: ws.workspaceId },
          data: { mode: answers.use === "student" ? "STUDENT" : "WORK" },
        });
      }
    }
  }

  // Sign-up can only be finished, never reopened: reopening would let the
  // sign-up-only workspace mode change run again.
  if (body.onboarded === true) {
    data.onboarded = true;
  }

  if (body.timeZone !== undefined) {
    const tz = typeof body.timeZone === "string" ? safeTimeZone(body.timeZone) : "UTC";
    if (tz !== body.timeZone) {
      return NextResponse.json({ error: "invalid_time_zone" }, { status: 400 });
    }
    data.timeZone = tz;
  }

  if (body.dashboardLayout !== undefined) {
    if (!isValidLayout(body.dashboardLayout)) {
      return NextResponse.json({ error: "invalid_dashboard_layout" }, { status: 400 });
    }
    data.dashboardLayout = body.dashboardLayout;
  }

  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data,
    select: { role: true, workspaceType: true, onboarded: true, dashboardLayout: true, timeZone: true },
  });

  return NextResponse.json(updated);
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  let body: { confirmEmail?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { email: true },
  });

  if (!user?.email || body.confirmEmail?.trim().toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json(
      { error: "email_mismatch", message: "Type your email exactly to confirm deletion." },
      { status: 400 }
    );
  }

  // Cascade deletes (already configured in schema) remove everything
  // this user owns: Decisions, Objectives, StrategicBets, Risks,
  // AutomationRules, Contacts, Documents, Projects, Tasks, sent Invites,
  // and their Account/Session records.
  await prisma.user.delete({ where: { id: session.user.id } });

  return NextResponse.json({ deleted: true });
}