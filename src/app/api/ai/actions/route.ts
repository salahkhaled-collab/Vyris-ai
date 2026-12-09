import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getScope } from "@/lib/task-access";
import { prisma } from "@/lib/prisma";
import { runTool } from "@/lib/ai/tools";
import { isWriteTool, normalizeActionInput } from "@/lib/ai/actions";
import { createHash } from "crypto";
import { consume, isLimited, DAY, MINUTE } from "@/lib/rate-limit";

// Some actions (task status) can run automation rules that send email.
export const maxDuration = 30;

/**
 * POST /api/ai/actions { tool, input }: run a change the assistant proposed,
 * after the user clicked Approve. It runs as the signed-in user through the
 * same tool code, so every access check applies; only write tools are allowed.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { tool?: unknown; input?: unknown; actionId?: unknown; runId?: unknown } | null;
  const tool = typeof body?.tool === "string" ? body.tool : "";
  const input = body?.input && typeof body.input === "object" && !Array.isArray(body.input) ? (body.input as Record<string, unknown>) : null;
  if (!isWriteTool(tool) || !input) {
    return NextResponse.json({ error: "invalid_action", message: "That action can't be run." }, { status: 400 });
  }
  if (!(await consume(`ai-action:${session.user.id}`, 60, MINUTE))) {
    return NextResponse.json({ error: "rate_limited", message: "Too many actions at once. Wait a minute." }, { status: 429 });
  }

  // The same normalisation the proposal went through: what was shown is what runs.
  const normalized = normalizeActionInput(tool, input);
  if (!normalized.ok) {
    return NextResponse.json({ error: "invalid_action", message: normalized.error }, { status: 400 });
  }

  // Each proposal runs at most once: "Try again" after a slow response, or a
  // double click, mustn't create the same project twice.
  const actionId = typeof body?.actionId === "string" ? body.actionId.slice(0, 200) : "";
  const doneKey = actionId
    ? "ai-action-done:" +
      createHash("sha256").update(`${session.user.id}|${actionId}|${tool}|${JSON.stringify(normalized.input)}`).digest("hex")
    : null;
  if (doneKey && (await isLimited(doneKey, 1, DAY))) {
    return NextResponse.json({ ok: true, alreadyDone: true });
  }

  try {
    const scope = await getScope(session.user.id);
    // A proposal saved by a scheduled bot runs only in the workspace it was made in.
    const runId = typeof body?.runId === "string" ? body.runId.slice(0, 64) : "";
    if (runId) {
      const run = await prisma.botRun.findFirst({ where: { id: runId, userId: scope.userId }, select: { workspaceId: true } });
      if (!run) return NextResponse.json({ error: "not_found" }, { status: 404 });
      if (run.workspaceId !== scope.workspaceId) {
        return NextResponse.json({ error: "wrong_workspace", message: "This was proposed in another workspace. Switch to it to approve." }, { status: 409 });
      }
    }
    const result = (await runTool(tool, normalized.input, scope)) as { ok?: boolean; error?: string } | null;
    if (result && result.ok === false) {
      return NextResponse.json({ error: "action_failed", message: result.error ?? "That didn't work.", result }, { status: 422 });
    }
    if (doneKey) await consume(doneKey, 1, DAY).catch(() => {});
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    console.error("AI action failed:", err);
    return NextResponse.json({ error: "action_failed", message: "That didn't work. Try again." }, { status: 500 });
  }
}
