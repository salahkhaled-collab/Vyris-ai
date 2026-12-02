// src/lib/microsoft.ts
//
// Outlook (Microsoft 365 and personal Outlook.com) through Microsoft Graph.
// Server-only. Mirrors the Google side: tokens live in the NextAuth Account
// row (provider "azure-ad"), are refreshed when they expire, and a token that
// Microsoft rejects is refreshed once and retried; if it's still rejected, the
// connection is marked broken so the app asks to reconnect.
//
// The whole feature is off until AZURE_AD_CLIENT_ID and AZURE_AD_CLIENT_SECRET
// are set (see C:\Users\Salah\projects\vyris-outlook-setup.md).

import { prisma } from "@/lib/prisma";
import { stripQuoted, type GmailThread, type InboxMessage } from "@/lib/gmail";
import { MAX_DAYS_WAITING, MIN_DAYS_WAITING, pickUnanswered, type ThreadLastMessage, type Unanswered } from "@/lib/unanswered";

/** Same per-message cap as Gmail threads, so summaries cost the same. */
const MAX_THREAD_MESSAGE_CHARS = 4000;

export const OUTLOOK_PROVIDER = "azure-ad";

/** Read-only for now. Sending (Mail.Send) is a later step. */
export const OUTLOOK_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "Mail.Read",
  "Calendars.Read",
];

export type OutlookNeed = "mail" | "calendar";
const NEED_SCOPE: Record<OutlookNeed, string> = { mail: "mail.read", calendar: "calendars.read" };

const GRAPH = "https://graph.microsoft.com/v1.0";
export const GRAPH_TIMEOUT_MS = 15_000;

export function isOutlookConfigured(): boolean {
  return Boolean(process.env.AZURE_AD_CLIENT_ID && process.env.AZURE_AD_CLIENT_SECRET);
}

export function outlookTenant(): string {
  return process.env.AZURE_AD_TENANT_ID || "common";
}

/** Microsoft returns scopes as full URLs or short names, in any case. */
export function hasOutlookScope(scope: string | null | undefined, need: OutlookNeed): boolean {
  if (!scope) return false;
  const want = NEED_SCOPE[need];
  return scope
    .toLowerCase()
    .split(/\s+/)
    .some((s) => s === want || s.endsWith("/" + want));
}

export class GraphError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export class OutlookReconnectNeeded extends Error {
  constructor() {
    super("Your Outlook connection stopped working. Click Connect Outlook to reconnect.");
  }
}

export type OutlookTokenError = "not_configured" | "no_account" | "missing_scope" | "no_refresh_token" | "refresh_failed";

/** Forget a dead Outlook connection so screens ask to reconnect and jobs skip it. */
export async function markOutlookConnectionBroken(userId: string): Promise<void> {
  await prisma.account
    .updateMany({ where: { userId, provider: OUTLOOK_PROVIDER }, data: { scope: "", access_token: null } })
    .catch((e: unknown) => console.error("[outlook] could not mark connection broken:", e));
}

/** A valid Microsoft access token for the user, refreshed if it has expired. */
export async function getMicrosoftAccessToken(
  userId: string,
  need: OutlookNeed,
  opts: { forceRefresh?: boolean } = {}
): Promise<{ accessToken: string | null; error?: OutlookTokenError }> {
  if (!isOutlookConfigured()) return { accessToken: null, error: "not_configured" };
  const account = await prisma.account.findFirst({ where: { userId, provider: OUTLOOK_PROVIDER } });
  if (!account) return { accessToken: null, error: "no_account" };
  if (!hasOutlookScope(account.scope, need)) return { accessToken: null, error: "missing_scope" };

  const now = Math.floor(Date.now() / 1000);
  const isExpired = !account.expires_at || account.expires_at < now + 60;
  if (!isExpired && account.access_token && !opts.forceRefresh) return { accessToken: account.access_token };
  if (!account.refresh_token) return { accessToken: null, error: "no_refresh_token" };

  try {
    const res = await fetch(`https://login.microsoftonline.com/${outlookTenant()}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.AZURE_AD_CLIENT_ID as string,
        client_secret: process.env.AZURE_AD_CLIENT_SECRET as string,
        grant_type: "refresh_token",
        refresh_token: account.refresh_token,
        scope: OUTLOOK_SCOPES.join(" "),
      }),
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });
    const refreshed = await res.json();
    if (!res.ok) throw refreshed;
    await prisma.account.update({
      where: { id: account.id },
      data: {
        access_token: refreshed.access_token,
        expires_at: Math.floor(Date.now() / 1000) + Number(refreshed.expires_in ?? 3600),
        // Microsoft rotates refresh tokens; keep the newest.
        refresh_token: refreshed.refresh_token ?? account.refresh_token,
        ...(typeof refreshed.scope === "string" ? { scope: refreshed.scope } : {}),
      },
    });
    return { accessToken: refreshed.access_token };
  } catch (err) {
    console.error("[outlook] token refresh failed:", (err as { error?: string })?.error ?? err);
    // invalid_grant: revoked or expired. interaction_required / consent_required:
    // Microsoft needs the user to sign in or consent again. Either way, only
    // reconnecting helps, so stop retrying and ask for it.
    const code = (err as { error?: unknown } | null)?.error;
    if (code === "invalid_grant" || code === "interaction_required" || code === "consent_required") {
      await markOutlookConnectionBroken(userId);
      return { accessToken: null, error: "missing_scope" };
    }
    return { accessToken: null, error: "refresh_failed" };
  }
}

/** Same contract as withGoogleToken: refresh once and retry on a 401, then ask to reconnect. */
export async function withMicrosoftToken<T>(
  userId: string,
  need: OutlookNeed,
  run: (accessToken: string) => Promise<T>
): Promise<{ value: T } | { error: OutlookTokenError }> {
  const first = await getMicrosoftAccessToken(userId, need);
  if (!first.accessToken) return { error: first.error ?? "no_account" };
  try {
    return { value: await run(first.accessToken) };
  } catch (err) {
    if (!(err instanceof GraphError && err.status === 401)) throw err;
  }
  const retry = await getMicrosoftAccessToken(userId, need, { forceRefresh: true });
  if (!retry.accessToken) {
    await markOutlookConnectionBroken(userId);
    throw new OutlookReconnectNeeded();
  }
  try {
    return { value: await run(retry.accessToken) };
  } catch (err) {
    if (!(err instanceof GraphError && err.status === 401)) throw err;
    await markOutlookConnectionBroken(userId);
    throw new OutlookReconnectNeeded();
  }
}

async function graphFetch<T>(token: string, path: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${GRAPH}${path}`, {
    headers: { Authorization: `Bearer ${token}`, ...headers },
    cache: "no-store",
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
  });
  if (!res.ok) {
    console.error("Graph API error:", res.status, await res.text().catch(() => ""));
    throw new GraphError(res.status, res.status === 404 ? "Email not found." : "Could not reach Outlook.");
  }
  return (await res.json()) as T;
}

// ── Mail ─────────────────────────────────────────────────────────────────────

interface GraphAddress {
  emailAddress?: { name?: string; address?: string };
}

interface GraphMessage {
  id: string;
  conversationId?: string;
  subject?: string | null;
  bodyPreview?: string;
  isRead?: boolean;
  receivedDateTime?: string;
  from?: GraphAddress;
  toRecipients?: GraphAddress[];
  inferenceClassification?: "focused" | "other";
  body?: { contentType?: "html" | "text"; content?: string };
}

function displayFrom(a: GraphAddress | undefined): { from: string; fromEmail: string } {
  const name = a?.emailAddress?.name?.trim() ?? "";
  const email = a?.emailAddress?.address?.trim() ?? "";
  if (name && email && name !== email) return { from: `${name} <${email}>`, fromEmail: email.toLowerCase() };
  return { from: name || email, fromEmail: email.toLowerCase() };
}

/** Turn a Graph message into the same shape the Gmail inbox uses. */
export function toInboxMessageFromGraph(m: GraphMessage): InboxMessage {
  const { from, fromEmail } = displayFrom(m.from);
  return {
    id: m.id,
    threadId: m.conversationId ?? m.id,
    from,
    fromEmail,
    subject: m.subject?.trim() || "(No subject)",
    snippet: m.bodyPreview ?? "",
    unread: m.isRead === false,
    timestamp: m.receivedDateTime ?? new Date(0).toISOString(),
    // Outlook's "Other" tab mixes newsletters with first-time human senders, so
    // it maps to Gmail's gentler Updates signal, not Promotions (which would
    // mark everything there low priority).
    labels: m.inferenceClassification === "other" ? ["CATEGORY_UPDATES"] : [],
    bulk: false,
  };
}

const LIST_FIELDS = "id,conversationId,subject,bodyPreview,isRead,receivedDateTime,from,inferenceClassification";

export async function listOutlookInbox(token: string, max = 15): Promise<InboxMessage[]> {
  const params = new URLSearchParams({
    $top: String(Math.min(Math.max(max, 1), 50)),
    $select: LIST_FIELDS,
    $orderby: "receivedDateTime desc",
  });
  const data = await graphFetch<{ value?: GraphMessage[] }>(token, `/me/mailFolders/inbox/messages?${params.toString()}`);
  return (data.value ?? []).map(toInboxMessageFromGraph);
}

export interface OutlookMessageBody {
  id: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  bodyHtml: string | null;
  bodyText: string | null;
}

export async function getOutlookMessage(token: string, id: string): Promise<OutlookMessageBody> {
  const params = new URLSearchParams({ $select: "id,subject,receivedDateTime,from,toRecipients,body" });
  const m = await graphFetch<GraphMessage>(token, `/me/messages/${encodeURIComponent(id)}?${params.toString()}`);
  const html = m.body?.contentType === "html" ? m.body.content ?? "" : null;
  const text = m.body?.contentType === "text" ? m.body.content ?? "" : null;
  return {
    id: m.id,
    from: displayFrom(m.from).from,
    to: (m.toRecipients ?? []).map((r) => displayFrom(r).from).join(", "),
    subject: m.subject?.trim() || "(No subject)",
    date: m.receivedDateTime ?? "",
    bodyHtml: html,
    bodyText: text,
  };
}

// ── Calendar ─────────────────────────────────────────────────────────────────

interface GraphEvent {
  id: string;
  subject?: string | null;
  isAllDay?: boolean;
  showAs?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  attendees?: { emailAddress?: { address?: string }; status?: { response?: string } }[];
  onlineMeeting?: { joinUrl?: string } | null;
  isOrganizer?: boolean;
  responseStatus?: { response?: string };
}

/** The Google Calendar event shape the calendar route already formats. */
export interface GoogleLikeEvent {
  id: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { email: string; self?: boolean; responseStatus?: string }[];
  hangoutLink?: string;
  transparency?: string;
}

const RESPONSE_MAP: Record<string, string> = {
  accepted: "accepted",
  organizer: "accepted",
  declined: "declined",
  tentativelyAccepted: "tentative",
  notResponded: "needsAction",
  none: "needsAction",
};

/** Graph gives UTC times without a zone suffix when asked for UTC; make them real ISO. */
function utcIso(dt: string | undefined): string | undefined {
  if (!dt) return undefined;
  return /[zZ]|[+-]\d\d:\d\d$/.test(dt) ? dt : `${dt}Z`;
}

export function toGoogleLikeEvent(e: GraphEvent, myEmail: string | null): GoogleLikeEvent {
  const start = utcIso(e.start?.dateTime);
  const end = utcIso(e.end?.dateTime);
  const me = myEmail?.toLowerCase() ?? null;
  const attendees = (e.attendees ?? [])
    .map((a) => {
      const email = a.emailAddress?.address?.toLowerCase() ?? "";
      const self = !!me && email === me;
      const mine = self ? RESPONSE_MAP[e.responseStatus?.response ?? ""] : undefined;
      return { email, self, responseStatus: mine ?? RESPONSE_MAP[a.status?.response ?? ""] };
    })
    .filter((a) => a.email);
  return {
    id: e.id,
    summary: e.subject ?? undefined,
    start: e.isAllDay ? { date: start?.slice(0, 10) } : { dateTime: start },
    end: e.isAllDay ? { date: end?.slice(0, 10) } : { dateTime: end },
    attendees,
    hangoutLink: e.onlineMeeting?.joinUrl ?? undefined,
    transparency: e.showAs === "free" ? "transparent" : "opaque",
  };
}

export async function listOutlookEvents(token: string, timeMin: Date, timeMax: Date, max: number): Promise<GoogleLikeEvent[]> {
  const params = new URLSearchParams({
    startDateTime: timeMin.toISOString(),
    endDateTime: timeMax.toISOString(),
    $top: String(Math.min(Math.max(max, 1), 250)),
    $orderby: "start/dateTime",
    $select: "id,subject,isAllDay,showAs,start,end,attendees,onlineMeeting,responseStatus",
  });
  const [data, me] = await Promise.all([
    graphFetch<{ value?: GraphEvent[] }>(token, `/me/calendarView?${params.toString()}`, {
      Prefer: 'outlook.timezone="UTC"',
    }),
    graphFetch<{ mail?: string | null; userPrincipalName?: string }>(token, "/me?$select=mail,userPrincipalName").catch(
      () => null
    ),
  ]);
  const myEmail = me?.mail ?? me?.userPrincipalName ?? null;
  return (data.value ?? []).map((e) => toGoogleLikeEvent(e, myEmail));
}

/** Which mail service a user reads from: Gmail first (the original), then Outlook. */
export async function mailSourceFor(userId: string): Promise<"gmail" | "outlook" | null> {
  // Outlook off: the original Gmail path, with no extra query.
  if (!isOutlookConfigured()) return "gmail";
  const accounts = await prisma.account.findMany({
    where: { userId, provider: { in: ["google", OUTLOOK_PROVIDER] } },
    select: { provider: true, scope: true },
  });
  const google = accounts.find((a) => a.provider === "google");
  if (google?.scope?.includes("gmail")) return "gmail";
  const outlook = accounts.find((a) => a.provider === OUTLOOK_PROVIDER);
  if (isOutlookConfigured() && hasOutlookScope(outlook?.scope, "mail")) return "outlook";
  return google ? "gmail" : null;
}

/** Same, for calendars. */
export async function calendarSourceFor(userId: string): Promise<"google" | "outlook" | null> {
  if (!isOutlookConfigured()) return "google";
  const accounts = await prisma.account.findMany({
    where: { userId, provider: { in: ["google", OUTLOOK_PROVIDER] } },
    select: { provider: true, scope: true },
  });
  const google = accounts.find((a) => a.provider === "google");
  if (google?.scope?.includes("calendar")) return "google";
  const outlook = accounts.find((a) => a.provider === OUTLOOK_PROVIDER);
  if (isOutlookConfigured() && hasOutlookScope(outlook?.scope, "calendar")) return "outlook";
  return google ? "google" : null;
}

// ── Threads (for summaries and sorting) ─────────────────────────────────────

/** The connected Outlook address (it can differ from the Vyris login). A rejected token throws. */
export async function getOutlookMailboxAddress(token: string): Promise<string | null> {
  try {
    const me = await graphFetch<{ mail?: string | null; userPrincipalName?: string }>(token, "/me?$select=mail,userPrincipalName");
    return (me.mail ?? me.userPrincipalName ?? "").toLowerCase() || null;
  } catch (err) {
    if (err instanceof GraphError && err.status === 401) throw err;
    return null;
  }
}

/** The whole conversation a message belongs to, in the same shape as a Gmail thread. */
export async function getOutlookThreadForMessage(token: string, messageId: string): Promise<GmailThread> {
  const msg = await graphFetch<{ conversationId?: string; subject?: string | null }>(
    token,
    `/me/messages/${encodeURIComponent(messageId)}?$select=conversationId,subject`
  );
  const cid = msg.conversationId ?? "";
  const params = new URLSearchParams({
    $filter: `conversationId eq '${cid.replace(/'/g, "''")}'`,
    $select: "id,from,receivedDateTime,internetMessageId,body",
    $top: "25",
  });
  // Plain-text bodies; Graph converts HTML for us.
  const data = await graphFetch<{ value?: (GraphMessage & { internetMessageId?: string })[] }>(
    token,
    `/me/messages?${params.toString()}`,
    { Prefer: 'outlook.body-content-type="text"' }
  );
  const messages = (data.value ?? [])
    .sort((a, b) => new Date(a.receivedDateTime ?? 0).getTime() - new Date(b.receivedDateTime ?? 0).getTime())
    .map((m) => ({
      id: m.id,
      from: displayFrom(m.from).from,
      date: m.receivedDateTime ?? "",
      messageIdHeader: m.internetMessageId ?? "",
      text: stripQuoted(m.body?.content ?? "").slice(0, MAX_THREAD_MESSAGE_CHARS),
    }));
  return { threadId: cid || messageId, subject: msg.subject?.trim() || "(No subject)", messages };
}

// ── Waiting on a reply (morning brief) ──────────────────────────────────────

export interface OutlookInboxHit {
  conversationId?: string;
  subject?: string | null;
  receivedDateTime?: string;
  from?: GraphAddress;
  inferenceClassification?: "focused" | "other";
}

export interface OutlookSentHit {
  conversationId?: string;
  sentDateTime?: string;
}

const DAY_MS = 86_400_000;

/** Graph $filter dates: plain UTC ISO without milliseconds. */
function graphDate(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Pure part of findOutlookUnansweredThreads. Picks conversations the way the
 * Gmail search does (an inbox message from someone else, not in Outlook's
 * "Other" tab, which is its Promotions, between 2 and 14 days old; most recent
 * first; at most `max`) and returns each one's newest message. A sent reply
 * newer than their last message makes that newest message "from me", so
 * pickUnanswered drops the conversation.
 */
export function outlookLastMessages(
  inbox: OutlookInboxHit[],
  sent: OutlookSentHit[],
  myAddress: string,
  now: Date,
  max = 10
): ThreadLastMessage[] {
  const me = myAddress.toLowerCase();
  const oldestAllowed = now.getTime() - MAX_DAYS_WAITING * DAY_MS;
  const newestAllowed = now.getTime() - MIN_DAYS_WAITING * DAY_MS;
  const newestIn = new Map<string, { from: string; at: number }>();
  const firstSubject = new Map<string, { subject: string; at: number }>();
  const candidates = new Map<string, number>();

  for (const m of inbox) {
    const cid = m.conversationId;
    const at = m.receivedDateTime ? new Date(m.receivedDateTime).getTime() : NaN;
    if (!cid || Number.isNaN(at)) continue;
    const { from, fromEmail } = displayFrom(m.from);
    const prev = newestIn.get(cid);
    if (!prev || prev.at < at) newestIn.set(cid, { from, at });
    const subj = firstSubject.get(cid);
    if (!subj || subj.at > at) firstSubject.set(cid, { subject: m.subject?.trim() ?? "", at });
    const theirs = fromEmail !== me && m.inferenceClassification !== "other";
    if (theirs && at >= oldestAllowed && at <= newestAllowed) candidates.set(cid, Math.max(candidates.get(cid) ?? 0, at));
  }

  const lastSent = new Map<string, number>();
  for (const s of sent) {
    const at = s.sentDateTime ? new Date(s.sentDateTime).getTime() : NaN;
    if (!s.conversationId || Number.isNaN(at)) continue;
    lastSent.set(s.conversationId, Math.max(lastSent.get(s.conversationId) ?? 0, at));
  }

  return Array.from(candidates.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([cid]) => {
      const got = newestIn.get(cid) as { from: string; at: number };
      const mine = lastSent.get(cid);
      const replied = mine !== undefined && mine > got.at;
      return {
        threadId: cid,
        from: replied ? me : got.from,
        subject: firstSubject.get(cid)?.subject ?? "",
        at: new Date(replied ? (mine as number) : got.at),
      };
    });
}

/**
 * Outlook version of gmail.findUnansweredThreads: the same Unanswered rows by
 * the same rules (lib/unanswered). Two Graph calls, in parallel: the last 14
 * days of the inbox and of Sent Items. A rejected token (401) throws a
 * GraphError so withMicrosoftToken can refresh and retry.
 */
export async function findOutlookUnansweredThreads(token: string, myAddress: string, now: Date, max = 10): Promise<Unanswered[]> {
  const since = graphDate(new Date(now.getTime() - MAX_DAYS_WAITING * DAY_MS));
  const inboxParams = new URLSearchParams({
    $filter: `receivedDateTime ge ${since}`,
    $orderby: "receivedDateTime desc",
    $select: "conversationId,subject,receivedDateTime,from,inferenceClassification",
    $top: "100",
  });
  const sentParams = new URLSearchParams({
    $filter: `sentDateTime ge ${since}`,
    $orderby: "sentDateTime desc",
    $select: "conversationId,sentDateTime",
    $top: "200",
  });
  // Spaces as %20, as Graph's docs show for $filter (none of these values has a literal "+").
  const qs = (p: URLSearchParams) => p.toString().replace(/\+/g, "%20");
  const [inbox, sent] = await Promise.all([
    graphFetch<{ value?: OutlookInboxHit[] }>(token, `/me/mailFolders/inbox/messages?${qs(inboxParams)}`),
    graphFetch<{ value?: OutlookSentHit[] }>(token, `/me/mailFolders/sentitems/messages?${qs(sentParams)}`),
  ]);
  return pickUnanswered(outlookLastMessages(inbox.value ?? [], sent.value ?? [], myAddress, now, max), myAddress, now);
}

// ── Saving to projects and the assistant's search ───────────────────────────

/**
 * One message's metadata in the same shape Gmail's getMessageMeta gives:
 * `from` is the sender's name (or address when there's no name) and
 * `fromEmail` the bare address. Throws GraphError(404) if it isn't in this mailbox.
 */
export async function getOutlookMessageMeta(token: string, id: string): Promise<InboxMessage> {
  const params = new URLSearchParams({ $select: LIST_FIELDS });
  const m = await graphFetch<GraphMessage>(token, `/me/messages/${encodeURIComponent(id)}?${params.toString()}`);
  const row = toInboxMessageFromGraph(m);
  const name = m.from?.emailAddress?.name?.trim() ?? "";
  return { ...row, from: name || row.fromEmail };
}

/** A Gmail-style search query translated for Microsoft Graph. */
export interface OutlookQuery {
  /** Only the Inbox folder ("in:inbox"); otherwise the whole mailbox. */
  inbox: boolean;
  /** The quoted KQL value for $search (words, from:, to:, cc:, subject:), or null. */
  search: string | null;
  /** is:unread -> false, is:read -> true, null when not asked. */
  isRead: boolean | null;
  /** newer_than: / after: as a lower bound on the received time. */
  since: Date | null;
}

const KQL_PROPS = new Set(["from", "to", "cc", "subject"]);
const NEWER_UNIT_MS: Record<string, number> = { h: 3_600_000, d: 86_400_000, m: 30 * 86_400_000, y: 365 * 86_400_000 };

/**
 * Translate the Gmail search syntax the assistant writes into Graph terms.
 * Plain words and from:/to:/cc:/subject: become KQL for $search; in:inbox picks
 * the Inbox folder; is:unread / is:read and newer_than: / after: become
 * conditions on the results. Anything Graph can't express (label:, category:,
 * older_than:, negations, …) is dropped rather than searched for as text.
 */
export function toOutlookQuery(q: string, now: Date = new Date()): OutlookQuery {
  const out: OutlookQuery = { inbox: false, search: null, isRead: null, since: null };
  const terms: string[] = [];
  // Tokens: key:"quoted value", "quoted phrase", or a bare word, optionally negated.
  const re = /(-?)(?:([A-Za-z_]+):)?(?:"([^"]*)"|(\S+))/g;
  for (const m of q.matchAll(re)) {
    if (m[1] === "-") continue;
    const key = m[2]?.toLowerCase();
    // Only letters, digits and a few address characters reach $search, so a
    // value can never close the quoted expression or add KQL operators.
    const words = (m[3] ?? m[4] ?? "")
      .split(/\s+/)
      .map((w) => w.replace(/[^\p{L}\p{N}@._+'-]/gu, ""))
      .filter((w) => w && !/^(OR|AND|NOT|NEAR)$/.test(w));
    if (words.length === 0) continue;
    const value = words.join(" ");
    if (!key) {
      terms.push(...words);
    } else if (KQL_PROPS.has(key)) {
      terms.push(...words.map((w) => `${key}:${w}`));
    } else if (key === "in" && value.toLowerCase() === "inbox") {
      out.inbox = true;
    } else if (key === "is" && /^(unread|read)$/i.test(value)) {
      out.isRead = value.toLowerCase() === "read";
    } else if (key === "newer_than") {
      const n = /^(\d{1,4})([hdmy])$/i.exec(value);
      if (n) out.since = new Date(now.getTime() - Number(n[1]) * NEWER_UNIT_MS[n[2].toLowerCase()]);
    } else if (key === "after") {
      const d = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(m[4] ?? "");
      if (d) out.since = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])));
    }
    // Anything else (label:, category:, has:, older_than:, before:, …): ignored.
  }
  if (out.since && Number.isNaN(out.since.getTime())) out.since = null;
  if (terms.length) out.search = `"${terms.slice(0, 20).join(" ")}"`;
  return out;
}

/**
 * Messages matching a Gmail-style query, newest first, in the inbox-row shape.
 * Graph doesn't take $orderby with $search on messages (search results are
 * already sorted by date), and /messages doesn't combine $filter with $search,
 * so when there are words to search for, the read/date conditions are applied
 * here on a larger page instead.
 */
export async function searchOutlookMessages(token: string, query: string, max = 10): Promise<InboxMessage[]> {
  const limit = Math.min(Math.max(Math.round(max) || 1, 1), 50);
  const q = toOutlookQuery(query);
  const base = q.inbox ? "/me/mailFolders/inbox/messages" : "/me/messages";
  const params = new URLSearchParams({ $select: LIST_FIELDS });

  if (q.search) {
    const narrowHere = q.isRead !== null || q.since !== null;
    params.set("$search", q.search);
    params.set("$top", String(narrowHere ? 50 : limit));
    const data = await graphFetch<{ value?: GraphMessage[] }>(token, `${base}?${params.toString()}`);
    return (data.value ?? [])
      .filter((m) => q.isRead === null || (m.isRead ?? false) === q.isRead)
      .filter((m) => !q.since || new Date(m.receivedDateTime ?? 0).getTime() >= q.since.getTime())
      .map(toInboxMessageFromGraph)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, limit);
  }

  // No words: a plain listing. With $filter and $orderby together, Graph wants
  // the $orderby property (receivedDateTime) first in the $filter.
  const filters: string[] = [];
  if (q.isRead !== null || q.since) filters.push(`receivedDateTime ge ${(q.since ?? new Date(0)).toISOString()}`);
  if (q.isRead !== null) filters.push(`isRead eq ${q.isRead}`);
  if (filters.length) params.set("$filter", filters.join(" and "));
  params.set("$orderby", "receivedDateTime desc");
  params.set("$top", String(limit));
  const data = await graphFetch<{ value?: GraphMessage[] }>(token, `${base}?${params.toString()}`);
  return (data.value ?? []).map(toInboxMessageFromGraph);
}
