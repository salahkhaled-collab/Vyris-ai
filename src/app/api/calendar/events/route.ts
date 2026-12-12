import { NextRequest, NextResponse } from "next/server";
import { allDayEnd, parseEventInput } from "@/lib/calendar-events";
import { addMinutesWallClock } from "@/lib/event-kind";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getGoogleAccessToken } from "@/lib/google-token";
import { OutlookReconnectNeeded, calendarSourceFor, withMicrosoftToken } from "@/lib/microsoft";
import { graphOk, graphWrite, outlookEventBody, outlookTime } from "@/lib/outlook-write";

function outlookFailure(err: unknown, what: string) {
  if (err instanceof OutlookReconnectNeeded) return NextResponse.json({ error: "reconnect", message: err.message }, { status: 401 });
  console.error(`Outlook calendar ${what} failed:`, err);
  return NextResponse.json({ error: `${what}_failed`, message: "Could not reach Outlook Calendar." }, { status: 500 });
}

const RECONNECT = { error: "insufficient_scope", message: "Reconnect Outlook to let Vyris change your calendar." };

async function createOutlookEvent(userId: string, req: NextRequest) {
  const parsed = parseEventInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: "invalid_input", message: parsed.error }, { status: 400 });
  const { kind, title, startTime, endTime, allDay, description, timeZone } = parsed;
  const reminder = kind === "reminder";
  const day = startTime.slice(0, 10);
  const body = outlookEventBody({
    subject: title,
    body: description || undefined,
    ...(allDay
      ? {
          start: { dateTime: `${day}T00:00:00`, timeZone: timeZone || "UTC" },
          end: { dateTime: `${allDayEnd(day, (endTime ?? startTime).slice(0, 10))}T00:00:00`, timeZone: timeZone || "UTC" },
          isAllDay: true,
        }
      : {
          start: outlookTime(startTime, timeZone),
          end: outlookTime(reminder ? addMinutesWallClock(startTime, 15) : endTime ?? startTime, timeZone),
        }),
    free: reminder,
    ...(reminder && !allDay ? { remindMinutesBefore: 0 } : {}),
  });
  try {
    const r = await withMicrosoftToken(userId, "calendar_write", (token) => graphWrite(token, "POST", "/me/events", body));
    if ("error" in r || r.value.status === 403) return NextResponse.json(RECONNECT, { status: 403 });
    if (!graphOk(r.value.status)) return NextResponse.json({ error: "calendar_api_error", message: "Could not create the event." }, { status: 502 });
    return NextResponse.json({ event: r.value.data });
  } catch (err) {
    return outlookFailure(err, "insert");
  }
}

async function deleteOutlookEvent(userId: string, eventId: string) {
  try {
    const r = await withMicrosoftToken(userId, "calendar_write", (token) => graphWrite(token, "DELETE", `/me/events/${encodeURIComponent(eventId)}`));
    if ("error" in r || r.value.status === 403) return NextResponse.json(RECONNECT, { status: 403 });
    if (r.value.status === 404) return NextResponse.json({ error: "not_found", message: "Event not found." }, { status: 404 });
    if (!graphOk(r.value.status)) return NextResponse.json({ error: "calendar_api_error", message: "Could not delete the event." }, { status: 502 });
    return NextResponse.json({ success: true });
  } catch (err) {
    return outlookFailure(err, "delete");
  }
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "not_authenticated", message: "Sign in with Google to add events." },
      { status: 401 }
    );
  }

  if ((await calendarSourceFor(session.user.id)) === "outlook") return createOutlookEvent(session.user.id, req);

  const { accessToken, error } = await getGoogleAccessToken(session.user.id, "calendar");

  if (!accessToken) {
    const message =
      error === "no_refresh_token" || error === "refresh_failed"
        ? "Your Google connection expired. Click Connect to reconnect."
        : "Connect Google Calendar to add events.";
    return NextResponse.json({ error: error ?? "not_authenticated", message }, { status: 401 });
  }

  const body: unknown = await req.json().catch(() => null);
  const parsed = parseEventInput(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: "invalid_input", message: parsed.error }, { status: 400 });
  }
  const { kind, title, startTime, endTime, allDay, description, timeZone } = parsed;
  const tag = { extendedProperties: { private: { vyrisKind: kind } } };
  const reminderExtras =
    kind === "reminder"
      ? {
          transparency: "transparent",
          reminders: allDay ? { useDefault: true } : { useDefault: false, overrides: [{ method: "popup", minutes: 0 }] },
        }
      : {};
  const timedEnd = kind === "reminder" ? addMinutesWallClock(startTime, 15) : endTime ?? startTime;

  const eventBody = allDay
    ? {
        summary: title,
        description,
        start: { date: startTime.slice(0, 10) },
        end: { date: allDayEnd(startTime.slice(0, 10), (endTime ?? startTime).slice(0, 10)) },
        ...tag,
        ...reminderExtras,
      }
    : {
        summary: title,
        description,
        start: { dateTime: startTime, ...(timeZone ? { timeZone } : {}) },
        end: { dateTime: timedEnd, ...(timeZone ? { timeZone } : {}) },
        ...tag,
        ...reminderExtras,
      };

  try {
    const res = await fetch(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(eventBody),
      }
    );

    if (!res.ok) {
      const errBody = await res.text();
      console.error("Google Calendar insert error:", res.status, errBody);

      if (res.status === 403) {
        return NextResponse.json(
          {
            error: "insufficient_scope",
            message: "Reconnect Google Calendar to enable adding events.",
          },
          { status: 403 }
        );
      }

      return NextResponse.json(
        { error: "calendar_api_error", message: "Could not create the event." },
        { status: 502 }
      );
    }

    const created = await res.json();
    return NextResponse.json({ event: created });
  } catch (err) {
    console.error("Failed to create calendar event:", err);
    return NextResponse.json(
      { error: "insert_failed", message: "Could not reach Google Calendar." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "not_authenticated", message: "Sign in with Google to delete events." },
      { status: 401 }
    );
  }

  if ((await calendarSourceFor(session.user.id)) === "outlook") {
    const id = req.nextUrl.searchParams.get("eventId");
    if (!id) return NextResponse.json({ error: "invalid_input", message: "eventId is required." }, { status: 400 });
    return deleteOutlookEvent(session.user.id, id);
  }

  const { accessToken, error } = await getGoogleAccessToken(session.user.id, "calendar");

  if (!accessToken) {
    const message =
      error === "no_refresh_token" || error === "refresh_failed"
        ? "Your Google connection expired. Click Connect to reconnect."
        : "Connect Google Calendar to delete events.";
    return NextResponse.json({ error: error ?? "not_authenticated", message }, { status: 401 });
  }

  const eventId = req.nextUrl.searchParams.get("eventId");

  if (!eventId) {
    return NextResponse.json(
      { error: "invalid_input", message: "eventId is required." },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (!res.ok && res.status !== 410) {
      const errBody = await res.text();
      console.error("Google Calendar delete error:", res.status, errBody);

      if (res.status === 403) {
        return NextResponse.json(
          {
            error: "insufficient_scope",
            message: "Reconnect Google Calendar to enable deleting events.",
          },
          { status: 403 }
        );
      }

      if (res.status === 404) {
        return NextResponse.json(
          { error: "not_found", message: "Event not found." },
          { status: 404 }
        );
      }

      return NextResponse.json(
        { error: "calendar_api_error", message: "Could not delete the event." },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Failed to delete calendar event:", err);
    return NextResponse.json(
      { error: "delete_failed", message: "Could not reach Google Calendar." },
      { status: 500 }
    );
  }
}
