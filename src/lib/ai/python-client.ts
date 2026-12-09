// src/lib/ai/python-client.ts
//
// Client for Vyris's own LLM server. Works with ANY server that speaks the
// OpenAI-compatible /v1/chat/completions protocol (vLLM, Ollama, LM Studio,
// Together, Fireworks, your own Python FastAPI wrapper, ...). No Anthropic
// or OpenAI SDK involved — it's a plain fetch.
//
// Env vars (set in Vercel -> Project Settings -> Environment Variables):
//   PYTHON_LLM_URL      full endpoint, e.g. https://your-host/v1/chat/completions
//   PYTHON_LLM_API_KEY  optional, sent as "Authorization: Bearer <key>"
//   PYTHON_LLM_MODEL    optional, defaults to "vyris-local"

const REQUEST_TIMEOUT_MS = 45_000;
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 5_000;

/**
 * How long to wait before retrying a 429, or null when the wait is unknown or too
 * long to be worth holding the request open. Reads Retry-After (seconds) first, then
 * the provider's "try again in 225ms" / "in 1.5s" / "in 1m2s" text.
 */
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
  return Math.ceil(ms) + 100; // small margin so the window has really reset
}

export type PythonToolCallMessage = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type PythonMessage = {
  role: "user" | "assistant" | "tool";
  content: unknown;
  tool_calls?: PythonToolCallMessage[]; // assistant messages that requested tools
  tool_call_id?: string; // tool messages answering a request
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
  /** Ready-to-append assistant message (includes tool_calls) for agent loops. */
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
  /** Abort after this many ms (default 45s, never more). Lets callers fit a function time limit. */
  timeoutMs?: number;
}): Promise<PythonCompletion> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.PYTHON_LLM_API_KEY) {
    headers.Authorization = `Bearer ${process.env.PYTHON_LLM_API_KEY}`;
  }

  // OpenAI-compatible servers read the system prompt from the messages
  // array — a top-level "system" field is ignored by most of them.
  const messages = [
    ...(input.system ? [{ role: "system", content: input.system }] : []),
    ...input.messages,
  ];

  // Tool schemas: internal {name, description, input_schema} -> OpenAI function format.
  const tools = input.tools?.length
    ? input.tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.input_schema },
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

      // Include the provider's error body so Vercel logs show the real reason.
      const detail = (await response.text().catch(() => "")).slice(0, 500);
      // A per-minute limit that clears in a few seconds: wait and try again (at most twice).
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
