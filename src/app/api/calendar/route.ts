import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getGoogleAccessToken } from "@/lib/google-token";
import { OutlookReconnectNeeded, calendarSourceFor, isOutlookConfigured, listOutlookEvents, withMicrosoftToken } from "@/lib/microsoft";
import { calendarWindow, safeTimeZone } from "@/lib/calendar";
import { eventKind } from "@/lib/event-kind";

interface GoogleEvent {
  id: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { email: string; self?: boolean; responseStatus?: string }[];
  hangoutLink?: string;
  description?: string;
  transparency?: string;
  conferenceData?: unknown;
  extendedProperties?: { private?: Record<string, string> };
}

const RSVP = new Set(["accepted", "declined", "tentative", "needsAction"]);

/** The signed-in user's own RSVP, if they are on the attendee list. */
function selfRsvp(e: GoogleEvent): string | null {
  const status = e.attendees?.find((a) => a.self)?.responseStatus;
  return status && RSVP.has(status) ? status : null;
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "not_authenticated", message: "Sign in with Google to load your calendar." },
      { status: 401 }
    );
  }

  // range=today (default, dashboard) | week (Meetings) | month (Calendar grid)
  const rangeParam = req.nextUrl.searchParams.get("range");
  const range = rangeParam === "week" || rangeParam === "month" ? rangeParam : "today";

  // Days and times are the user's, not the server's (UTC on Vercel).
  const tz = safeTimeZone(req.nextUrl.searchParams.get("tz"));
  const { start: startOfDay, end: rangeEnd } = calendarWindow(range, new Date(), tz);
  const maxResults = range === "month" ? 250 : range === "week" ? 50 : 20;

  // Outlook calendar: events are converted to the Google shape, then formatted below.
  let outlookEvents: GoogleEvent[] | null = null;
  if ((await calendarSourceFor(session.user.id)) === "outlook") {
    try {
      const result = await withMicrosoftToken(session.user.id, "calendar", (token) =>
        listOutlookEvents(token, startOfDay, rangeEnd, maxResults)
      );
      if ("error" in result) {
        return NextResponse.json(
          { error: result.error, message: "Connect Outlook to see your schedule." },
          { status: 401 }
        );
      }
      outlookEvents = result.value;
    } catch (err) {
      if (err instanceof OutlookReconnectNeeded) {
        return NextResponse.json({ error: "reconnect", message: err.message }, { status: 401 });
      }
      console.error("Outlook calendar error:", err);
      return NextResponse.json(
        { error: "calendar_api_error", message: "Could not load calendar events." },
        { status: 502 }
      );
    }
  }

  let accessToken: string | null = null;
  if (!outlookEvents) {
    const google = await getGoogleAccessToken(session.user.id, "calendar");
    if (!google.accessToken) {
      const message =
        google.error === "no_refresh_token" || google.error === "refresh_failed"
          ? "Your Google connection expired. Click Connect to reconnect."
          : "Connect Google Calendar to see your schedule.";
      return NextResponse.json(
        { error: google.error ?? "not_authenticated", message, outlookAvailable: isOutlookConfigured() },
        { status: 401 }
      );
    }
    accessToken = google.accessToken;
  }

  const params = new URLSearchParams({
    timeMin: startOfDay.toISOString(),
    timeMax: rangeEnd.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(maxResults),
  });

  try {
    let events: GoogleEvent[];
    if (outlookEvents) {
      events = outlookEvents;
    } else {
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        }
      );

      if (!res.ok) {
        const body = await res.text();
        console.error("Google Calendar API error:", res.status, body);
        return NextResponse.json(
          { error: "calendar_api_error", message: "Could not load calendar events." },
          { status: 502 }
        );
      }

      const data = await res.json();
      events = data.items ?? [];
    }

    const formatted = events.map((e) => {
      const startRaw = e.start?.dateTime ?? e.start?.date;
      const allDay = !e.start?.dateTime;
      const time = allDay
        ? "All day"
        : startRaw
        ? new Date(startRaw).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: tz })
        : "";

      const attendeeCount = e.attendees?.length ?? 0;
      const metaParts: string[] = [];
      if (e.end?.dateTime && e.start?.dateTime) {
        const mins = Math.round(
          (new Date(e.end.dateTime).getTime() - new Date(e.start.dateTime).getTime()) / 60000
        );
        metaParts.push(`${mins} min`);
      }
      if (attendeeCount > 0) metaParts.push(`${attendeeCount} attendee${attendeeCount > 1 ? "s" : ""}`);
      if (e.hangoutLink) metaParts.push("Video call");

      return {
        id: e.id,
        date: startRaw ?? null, // full ISO date, used by Meetings to group by day
        time,
        title: e.summary ?? "(No title)",
        meta: metaParts.join(" · "),
        attendees: e.attendees?.map((a) => a.email) ?? [],
        videoLink: e.hangoutLink ?? null,
        // Exact times for conflict and focus-time checks (see src/lib/calendar.ts).
        start: startRaw ?? null,
        end: e.end?.dateTime ?? e.end?.date ?? null,
        allDay,
        selfStatus: selfRsvp(e),
        free: e.transparency === "transparent",
        kind: eventKind(e),
      };
    });

    return NextResponse.json({ events: formatted, source: outlookEvents ? "outlook" : "google" });
  } catch (err) {
    console.error("Failed to fetch calendar events:", err);
    return NextResponse.json(
      { error: "fetch_failed", message: "Could not reach Google Calendar." },
      { status: 500 }
    );
  }
}
