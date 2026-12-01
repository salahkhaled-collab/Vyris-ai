import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { GoogleReconnectNeeded, googleConnectMessage, withGoogleToken } from "@/lib/google-token";
import { GmailError, listInbox } from "@/lib/gmail";

const MAX_RESULTS = 15;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "not_authenticated", message: "Sign in with Google to load your inbox." },
      { status: 401 }
    );
  }

  try {
    // Refreshes and retries once if Google rejects the token.
    const result = await withGoogleToken(session.user.id, "gmail", (token) => listInbox(token, MAX_RESULTS));
    if ("error" in result) {
      return NextResponse.json(
        { error: result.error, message: googleConnectMessage(result.error, "see your inbox") },
        { status: 401 }
      );
    }
    return NextResponse.json({ messages: result.value });
  } catch (err: unknown) {
    if (err instanceof GoogleReconnectNeeded) {
      return NextResponse.json({ error: "reconnect", message: err.message }, { status: 401 });
    }
    console.error("Failed to fetch Gmail messages:", err);
    const status = err instanceof GmailError ? 502 : 500;
    return NextResponse.json({ error: "gmail_api_error", message: "Could not load your inbox." }, { status });
  }
}
