import { GRAPH_TIMEOUT_MS, GraphError } from "@/lib/microsoft";

const GRAPH = "https://graph.microsoft.com/v1.0";

export async function graphWrite<T = unknown>(token: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
  });
  if (res.status === 401) throw new GraphError(401, "Outlook sign-in expired.");
  const text = await res.text().catch(() => "");
  if (!res.ok && res.status !== 404) console.error("Graph write error:", method, res.status, text.slice(0, 300));
  let data: T | null = null;
  try {
    data = text ? (JSON.parse(text) as T) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

export const graphOk = (s: number) => s >= 200 && s < 300;

export async function sendOutlookMail(token: string, input: { to: string; subject: string; text: string; html?: string }): Promise<number> {
  const { status } = await graphWrite(token, "POST", "/me/sendMail", {
    message: {
      subject: input.subject,
      body: input.html ? { contentType: "HTML", content: input.html } : { contentType: "Text", content: input.text },
      toRecipients: [{ emailAddress: { address: input.to } }],
    },
    saveToSentItems: true,
  });
  return status;
}

export function outlookTime(dateTime: string, timeZone?: string | null): { dateTime: string; timeZone: string } {
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(dateTime)) {
    const t = new Date(dateTime);
    if (!Number.isNaN(t.getTime())) return { dateTime: t.toISOString().slice(0, 19), timeZone: "UTC" };
  }
  return { dateTime: dateTime.slice(0, 19), timeZone: timeZone || "UTC" };
}

export interface OutlookEventInput {
  subject: string;
  body?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  isAllDay?: boolean;
  free?: boolean;
  remindMinutesBefore?: number;
}

export function outlookEventBody(e: OutlookEventInput) {
  return {
    subject: e.subject,
    ...(e.body ? { body: { contentType: "Text", content: e.body } } : {}),
    start: e.start,
    end: e.end,
    isAllDay: Boolean(e.isAllDay),
    showAs: e.free ? "free" : "busy",
    ...(e.remindMinutesBefore !== undefined ? { isReminderOn: true, reminderMinutesBeforeStart: e.remindMinutesBefore } : {}),
  };
}
