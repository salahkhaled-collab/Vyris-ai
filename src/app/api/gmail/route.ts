import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { GoogleReconnectNeeded, googleConnectMessage, withGoogleToken } from "@/lib/google-token";
import { GmailError, listInbox } from "@/lib/gmail";
import { OutlookReconnectNeeded, isOutlookConfigured, listOutlookInbox, mailSourceFor, withMicrosoftToken } from "@/lib/microsoft";

const MAX_RESULTS = 15;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "not_authenticated", message: "Sign in with Google to load your inbox." },
      { status: 401 }
    );
  }

  // Lets the page offer "Connect Outlook" next to Gmail once Outlook is set up.
  const outlookAvailable = isOutlookConfigured();
  try {
    if ((await mailSourceFor(session.user.id)) === "outlook") {
      const result = await withMicrosoftToken(session.user.id, "mail", (token) => listOutlookInbox(token, MAX_RESULTS));
      if ("error" in result) {
        return NextResponse.json(
          { error: result.error, message: "Connect Outlook to see your inbox.", outlookAvailable },
          { status: 401 }
        );
      }
      return NextResponse.json({ messages: result.value, source: "outlook" });
    }
    // Refreshes and retries once if Google rejects the token.
    const result = await withGoogleToken(session.user.id, "gmail", (token) => listInbox(token, MAX_RESULTS));
    if ("error" in result) {
      return NextResponse.json(
        { error: result.error, message: googleConnectMessage(result.error, "see your inbox"), outlookAvailable },
        { status: 401 }
      );
    }
    return NextResponse.json({ messages: result.value, source: "gmail" });
  } catch (err: unknown) {
    if (err instanceof GoogleReconnectNeeded || err instanceof OutlookReconnectNeeded) {
      return NextResponse.json({ error: "reconnect", message: err.message, outlookAvailable }, { status: 401 });
    }
    console.error("Failed to fetch Gmail messages:", err);
    const status = err instanceof GmailError ? 502 : 500;
    return NextResponse.json({ error: "gmail_api_error", message: "Could not load your inbox." }, { status });
  }
}
