import { allowNullOptional } from "./tool-schema";

const REQUEST_TIMEOUT_MS = 45_000;
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 5_000;

export function shortRetryDelayMs(retryAfter: string | null, detail: string): number | null {
  let ms: number | null = null;
  const header = retryAfter === null || retryAfter.trim() === "" ? NaN : Number(retryAfter);
  if (Number.isFinite(header) && header >= 0) {
    ms = header * 1000;
  } else {
    const m = /try again in (?:(\d+)m(?!s))?([\d.]+)(ms|s)\b/i.exec(detail);
    if (m) ms = Number(m[1] ?? 0) * 60_000 + Number(m[2]) * (m[3].toLowerCase() === "ms" ? 1 : 1000);
  }
  if (ms === null || !Number.isFinite(ms) || ms > MAX_RETRY_WAIT_MS) return null;
  return Math.ceil(ms) + 100;
}

export type PythonToolCallMessage = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type PythonMessage = {
  role: "user" | "assistant" | "tool";
  content: unknown;
  tool_calls?: PythonToolCallMessage[];
  tool_call_id?: string;
};

export type PythonTool = {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
};

export type PythonToolCall = {
  id: string;
  name: string;
  input: Record<string, unknown>;
};

export type PythonCompletion = {
  text: string;
  toolCalls: PythonToolCall[];
  assistantContent: unknown;
  assistantMessage: PythonMessage;
};

function getPythonLlmUrl() {
  const url = process.env.PYTHON_LLM_URL?.trim();
  if (!url) throw new Error("PYTHON_LLM_URL is not configured");
  return url;
}

function normalizeCompletion(data: any): PythonCompletion {
  const message = data?.choices?.[0]?.message ?? data;
  const rawToolCalls = message?.tool_calls ?? data?.tool_calls ?? [];

  const toolCalls: PythonToolCall[] = Array.isArray(rawToolCalls)
    ? rawToolCalls
        .map((call: any, index: number) => {
          const rawInput = call.input ?? call.arguments ?? call.function?.arguments ?? {};
          let input: unknown = rawInput;
          if (typeof rawInput === "string") {
            try {
              input = JSON.parse(rawInput);
            } catch {
              input = {};
            }
          }
          return {
            id: String(call.id ?? `python-tool-${index}`),
            name: String(call.name ?? call.function?.name ?? ""),
            input: input && typeof input === "object" ? (input as Record<string, unknown>) : {},
          };
        })
        .filter((call) => call.name.length > 0)
    : [];

  const content = message?.content ?? data?.text ?? data?.reply ?? "";
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .filter((part: any) => part?.type === "text")
            .map((part: any) => part.text)
            .join("\n")
        : "";

  const assistantMessage: PythonMessage = {
    role: "assistant",
    content: text || null,
    ...(toolCalls.length
      ? {
          tool_calls: toolCalls.map((c) => ({
            id: c.id,
            type: "function" as const,
            function: { name: c.name, arguments: JSON.stringify(c.input) },
          })),
        }
      : {}),
  };

  return { text, toolCalls, assistantContent: content, assistantMessage };
}

export async function completeWithPythonLlm(input: {
  system?: string;
  messages: PythonMessage[];
  tools?: readonly PythonTool[];
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<PythonCompletion> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.PYTHON_LLM_API_KEY) {
    headers.Authorization = `Bearer ${process.env.PYTHON_LLM_API_KEY}`;
  }

  const messages = [
    ...(input.system ? [{ role: "system", content: input.system }] : []),
    ...input.messages,
  ];

  const tools = input.tools?.length
    ? input.tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: allowNullOptional(t.input_schema) },
      }))
    : undefined;

  const controller = new AbortController();
  const timeout = Math.min(input.timeoutMs ?? REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), Math.max(timeout, 1));

  const deadline = Date.now() + timeout;
  const body = JSON.stringify({
    model: process.env.PYTHON_LLM_MODEL ?? "vyris-local",
    messages,
    tools,
    max_tokens: input.maxTokens,
  });

  try {
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      response = await fetch(getPythonLlmUrl(), { method: "POST", headers, signal: controller.signal, body });
      if (response.ok) break;

      const detail = (await response.text().catch(() => "")).slice(0, 500);
      const wait = response.status === 429 ? shortRetryDelayMs(response.headers.get("retry-after"), detail) : null;
      if (wait === null || attempt >= MAX_RATE_LIMIT_RETRIES || Date.now() + wait + 1_000 > deadline) {
        throw new Error(`Python LLM request failed with status ${response.status}: ${detail}`);
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
    }

    return normalizeCompletion(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

export function pythonLlmConfigured() {
  return Boolean(process.env.PYTHON_LLM_URL?.trim());
}
