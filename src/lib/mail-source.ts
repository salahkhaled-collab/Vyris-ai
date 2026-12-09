import { getMailboxAddressStrict, getThreadForMessage, listInbox, type GmailThread, type InboxMessage } from "@/lib/gmail";
import { googleConnectMessage, withGoogleToken } from "@/lib/google-token";
import {
  getOutlookMailboxAddress,
  getOutlookThreadForMessage,
  listOutlookInbox,
  mailSourceFor,
  withMicrosoftToken,
} from "@/lib/microsoft";

export type MailRead<T> = { value: T } | { error: string; message: string };

export async function readInboxAndMailbox(
  userId: string,
  max: number,
  what: string
): Promise<MailRead<[InboxMessage[], string | null]>> {
  if ((await mailSourceFor(userId)) === "outlook") {
    const r = await withMicrosoftToken(userId, "mail", (t) =>
      Promise.all([listOutlookInbox(t, max), getOutlookMailboxAddress(t)])
    );
    return "error" in r ? { error: r.error, message: `Connect Outlook to ${what}.` } : r;
  }
  const r = await withGoogleToken(userId, "gmail", (t) => Promise.all([listInbox(t, max), getMailboxAddressStrict(t)]));
  return "error" in r ? { error: r.error, message: googleConnectMessage(r.error, what) } : r;
}

export async function readThreadAndMailbox(
  userId: string,
  messageId: string,
  what: string
): Promise<MailRead<[GmailThread, string | null]>> {
  if ((await mailSourceFor(userId)) === "outlook") {
    const r = await withMicrosoftToken(userId, "mail", (t) =>
      Promise.all([getOutlookThreadForMessage(t, messageId), getOutlookMailboxAddress(t)])
    );
    return "error" in r ? { error: r.error, message: `Connect Outlook to ${what}.` } : r;
  }
  const r = await withGoogleToken(userId, "gmail", (t) =>
    Promise.all([getThreadForMessage(t, messageId), getMailboxAddressStrict(t)])
  );
  return "error" in r ? { error: r.error, message: googleConnectMessage(r.error, what) } : r;
}
