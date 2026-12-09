import { completeWithPythonLlm, type PythonMessage } from "@/lib/ai/python-client";
import { rateLimitWait } from "@/lib/inbox-ai";
import { VYRIS_TOOLS, runTool, type VyrisToolName } from "@/lib/ai/tools";
import { pickTools, selectToolNames, toolNamesForAreas } from "@/lib/ai/tool-select";
import { botPromptSection } from "@/lib/bots";
import { loadUsableBot } from "@/lib/bots-server";
import { isRuleBot } from "@/lib/bots-rules";
import { runRuleBot } from "@/lib/bots-rules-server";
import { describeOpenItem } from "@/lib/ai/open-item";
import { VYRIS_STUDENT_PROMPT, VYRIS_SYSTEM_PROMPT } from "@/lib/ai/system-prompt";
import { prisma } from "@/lib/prisma";
import { buildSystemPromptWithContext } from "@/lib/ai/context";
import { getScope } from "@/lib/task-access";
import type { Scope } from "@/lib/ai/scope";
import {
  AWAITING_APPROVAL,
  actionDetails,
  describeAction,
  isWriteTool,
  normalizeActionInput,
  type PendingAction,
} from "@/lib/ai/actions";

export const MAX_HISTORY_MESSAGES = 10;
const MAX_TOOL_ROUNDS = 5;
const MAX_TOKENS = 1200;
const MAX_TOOL_RESULT_CHARS = 12_000;
export const TURN_BUDGET_MS = 40_000;
const MIN_CALL_MS = 8_000;

export function canRetryAfter(waitMs: number, leftMs: number): boolean {
  return waitMs <= 30_000 && leftMs - waitMs >= MIN_CALL_MS;
}
const KNOWN_TOOLS = new Set<string>(VYRIS_TOOLS.map((t) => t.name));

export type ChatMessage = { role: "user" | "assistant"; content: string };

export interface AssistantTurnInput {
  userId: string;
  text: string;
  history: ChatMessage[];
  page?: string | null;
  botId?: string | null;
  path?: string | null;
  scope?: Scope;
}

export function sanitizeHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m): m is ChatMessage =>
        !!m &&
        typeof m === "object" &&
        ((m as ChatMessage).role === "user" || (m as ChatMessage).role === "assistant") &&
        typeof (m as ChatMessage).content === "string"
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content }));
}

export interface AssistantTurnResult {
  reply: string;
  pendingActions: PendingAction[];
}

const MAX_PENDING_ACTIONS = 5;

export async function runAssistantTurn(input: AssistantTurnInput): Promise<AssistantTurnResult> {
  const pendingActions: PendingAction[] = [];
  const done = (reply: string): AssistantTurnResult => ({ reply, pendingActions });
  const deadline = Date.now() + TURN_BUDGET_MS;
  const scope = input.scope ?? (await getScope(input.userId));
  const ws = await prisma.workspace
    .findUnique({ where: { id: scope.workspaceId }, select: { mode: true } })
    .catch(() => null);
  const bot = input.botId ? await loadUsableBot(scope, input.botId) : null;
  if (input.botId && !bot) return done("That bot isn't available any more. Pick another one, or chat without a bot.");
  if (bot && isRuleBot(bot.template)) {
    const r = await runRuleBot(bot.template, scope);
    pendingActions.push(...r.pendingActions);
    return done(r.reply);
  }
  const baseSystem = await buildSystemPromptWithContext(ws?.mode === "STUDENT" ? VYRIS_STUDENT_PROMPT : VYRIS_SYSTEM_PROMPT, {
    userId: input.userId,
    scope,
    page: input.page ?? null,
  });
  const openItem = await describeOpenItem(scope, input.path).catch(() => null);
  const withItem = openItem ? `${baseSystem}

${openItem}` : baseSystem;
  const system = bot ? `${withItem}

${botPromptSection(bot)}` : withItem;
  const messages: PythonMessage[] = [
    ...input.history.slice(-MAX_HISTORY_MESSAGES),
    { role: "user", content: input.text },
  ];
  const lastUser = [...input.history].reverse().find((m) => m.role === "user")?.content ?? "";
  const botTools = toolNamesForAreas(bot?.areas ?? []);
  const tools = pickTools(VYRIS_TOOLS, bot ? botTools : selectToolNames([input.text, lastUser], input.page));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const left = deadline - Date.now();
    if (left < MIN_CALL_MS) {
      return done("That took longer than I can spend on one reply. Ask again to continue.");
    }
    const call = () =>
      completeWithPythonLlm({ system, messages, tools, maxTokens: MAX_TOKENS, timeoutMs: deadline - Date.now() });
    let completion;
    try {
      completion = await call();
    } catch (err) {
      const wait = rateLimitWait(err);
      if (wait === null || !canRetryAfter(wait * 1000, deadline - Date.now())) throw err;
      await new Promise((res) => setTimeout(res, wait * 1000));
      completion = await call();
    }

    if (completion.toolCalls.length === 0) return done(completion.text);

    messages.push(completion.assistantMessage);
    for (const call of completion.toolCalls) {
      if (deadline - Date.now() < MIN_CALL_MS) {
        return done("That took longer than I can spend on one reply. Ask again to continue.");
      }
      let content: string;
      try {
        if (!KNOWN_TOOLS.has(call.name)) throw new Error(`Unknown tool: ${call.name}`);
        if (bot && !botTools.has(call.name)) {
          content = JSON.stringify({ ok: false, error: `${call.name} isn't one of this bot's tools. Say you can't do that here.` });
        } else if (isWriteTool(call.name)) {
          const normalized = normalizeActionInput(call.name, call.input);
          if (pendingActions.length >= MAX_PENDING_ACTIONS) {
            content = JSON.stringify({ ok: false, error: "Too many proposed changes in one reply. Propose fewer." });
          } else if (!normalized.ok) {
            content = JSON.stringify({ ok: false, error: normalized.error });
          } else {
            pendingActions.push({
              id: call.id,
              tool: call.name,
              input: normalized.input,
              summary: await describeAction(call.name, normalized.input, scope),
              details: actionDetails(normalized.input),
            });
            content = JSON.stringify(AWAITING_APPROVAL);
          }
          if (content.length > MAX_TOOL_RESULT_CHARS) content = content.slice(0, MAX_TOOL_RESULT_CHARS);
          messages.push({ role: "tool", tool_call_id: call.id, content });
          continue;
        }
        const result = await runTool(call.name as VyrisToolName, call.input, scope);
        content = JSON.stringify(result);
      } catch (err: unknown) {
        content = JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      if (content.length > MAX_TOOL_RESULT_CHARS) {
        content = content.slice(0, MAX_TOOL_RESULT_CHARS) + "…[truncated]";
      }
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }
  }

  return done("I gathered some information but hit my tool-call limit before finishing. Try narrowing the question.");
}

export function assistantBusyMessage(seconds: number): string {
  return `Vyris is busy right now (free AI plan limit). Wait about ${seconds} seconds and ask again.`;
}
