import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { GoogleReconnectNeeded, googleConnectMessage, withGoogleToken } from "@/lib/google-token";
import { GmailError, extractBody, getHeader, type GmailHeader } from "@/lib/gmail";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "not_authenticated", message: "Sign in with Google to view this email." },
      { status: 401 }
    );
  }

  try {
    // Refreshes and retries once if Google rejects the token.
    const result = await withGoogleToken(session.user.id, "gmail", async (accessToken) => {
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
        { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" }
      );
      if (!res.ok) {
        console.error("Gmail get error:", res.status, await res.text().catch(() => ""));
        throw new GmailError(res.status, "Could not load this email.");
      }
      return res.json();
    });
    if ("error" in result) {
      return NextResponse.json(
        { error: result.error, message: googleConnectMessage(result.error, "view this email") },
        { status: 401 }
      );
    }

    const data = result.value;
    const headers = data.payload?.headers as GmailHeader[] | undefined;
    const { html, text } = extractBody(data.payload);

    return NextResponse.json({
      id: data.id,
      from: getHeader(headers, "From"),
      to: getHeader(headers, "To"),
      subject: getHeader(headers, "Subject") || "(No subject)",
      date: getHeader(headers, "Date"),
      bodyHtml: html,
      bodyText: text,
    });
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) {
      return NextResponse.json({ error: "reconnect", message: err.message }, { status: 401 });
    }
    if (err instanceof GmailError) {
      return NextResponse.json({ error: "gmail_api_error", message: "Could not load this email." }, { status: 502 });
    }
    console.error("Failed to fetch email body:", err);
    return NextResponse.json(
      { error: "fetch_failed", message: "Could not reach Gmail." },
      { status: 500 }
    );
  }
}
