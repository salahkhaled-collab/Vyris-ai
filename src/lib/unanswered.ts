export interface ThreadLastMessage {
  threadId: string;
  from: string;
  subject: string;
  at: Date;
}

export interface Unanswered {
  threadId: string;
  from: string;
  subject: string;
  daysWaiting: number;
}

export const MIN_DAYS_WAITING = 2;
export const MAX_DAYS_WAITING = 14;

const NO_REPLY = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster)/;
const ROLE = /^(notifications?|notify|newsletters?|news|updates?|alerts?|billing|receipts?|support|info|marketing)@/;

export function addressOf(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

export function isAutomatedSender(from: string): boolean {
  const address = addressOf(from);
  return NO_REPLY.test(address) || ROLE.test(address);
}

export function nameOf(from: string): string {
  const name = from.replace(/<[^>]*>/, "").replace(/"/g, "").trim();
  return name || addressOf(from);
}

export function pickUnanswered(threads: ThreadLastMessage[], myAddress: string, now: Date): Unanswered[] {
  const me = myAddress.toLowerCase();
  return threads
    .filter((t) => addressOf(t.from) !== me && !isAutomatedSender(t.from))
    .map((t) => ({
      threadId: t.threadId,
      from: nameOf(t.from),
      subject: t.subject || "(No subject)",
      daysWaiting: Math.floor((now.getTime() - t.at.getTime()) / 86_400_000),
    }))
    .filter((u) => u.daysWaiting >= MIN_DAYS_WAITING && u.daysWaiting <= MAX_DAYS_WAITING)
    .sort((a, b) => b.daysWaiting - a.daysWaiting);
}
