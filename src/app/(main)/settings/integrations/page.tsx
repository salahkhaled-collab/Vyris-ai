"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plug } from "lucide-react";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { ErrorState } from "@/components/ui/ErrorState";
import { GoogleConnectDialog } from "@/components/onboarding/GoogleConnectDialog";
import { PushToggle } from "@/components/notifications/PushToggle";
import { MoodlePanel } from "@/components/study/MoodlePanel";
import { connectOutlook } from "@/lib/outlook-connect";
import type { GoogleFeature } from "@/lib/google-scopes";
import { cn } from "@/lib/utils";

interface Status {
  mode: "WORK" | "STUDENT";
  google: { account: boolean; gmail: boolean; calendar: boolean };
  outlook: { configured: boolean; account: boolean; mail: boolean; calendar: boolean };
  taskCalendar: { enabled: boolean; error: string | null };
}

const primary = "px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50 whitespace-nowrap";
const secondary = "px-3 py-1.5 rounded-lg text-xs font-medium border border-line bg-panel-2 disabled:opacity-50 whitespace-nowrap";

function Badge({ on, label }: { on: boolean; label?: string }) {
  return (
    <span className={cn("text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap", on ? "bg-signal/10 text-signal" : "bg-panel-2 text-muted")}>
      {label ?? (on ? "Connected" : "Not connected")}
    </span>
  );
}

function Row({
  name,
  detail,
  badge,
  note,
  children,
}: {
  name: string;
  detail: string;
  badge: React.ReactNode;
  note?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display text-lg">{name}</h2>
            {badge}
          </div>
          <p className="text-xs text-muted mt-1">{detail}</p>
          {note && <p className="text-xs text-red-600 mt-2" role="status">{note}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2 shrink-0">{children}</div>}
      </div>
    </Panel>
  );
}

export default function IntegrationsPage() {
  const [s, setS] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [google, setGoogle] = useState<GoogleFeature[] | null>(null);
  const closeGoogle = useCallback(() => setGoogle(null), []);

  const load = useCallback(async () => {
    const res = await fetch("/api/integrations", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return setFailed(true);
    setS(await res.json());
    setFailed(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function disconnect(provider: "google" | "outlook") {
    if (!window.confirm(`Disconnect ${provider === "google" ? "Google (Gmail and Calendar)" : "Outlook"}? Vyris stops reading that inbox and calendar.`)) return;
    setBusy(provider);
    setError(null);
    const res = await fetch(`/api/integrations?provider=${provider}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError("Couldn't disconnect. Try again.");
    await load();
    setBusy(null);
  }

  async function toggleSync(enabled: boolean) {
    setBusy("sync");
    setError(null);
    const res = await fetch("/api/calendar/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }).catch(() => null);
    if (!res?.ok) setError("Couldn't change calendar sync. Try again.");
    await load();
    setBusy(null);
  }

  const brokenNote = "If you didn't disconnect it, the connection stopped working. Connect again to fix it.";
  const g = s?.google;
  const o = s?.outlook;
  const calendarConnected = Boolean(g?.calendar || o?.calendar);

  return (
    <div className="flex-1 flex flex-col overflow-y-auto scroll-thin">
      <Topbar eyebrow="Settings" title="Integrations" titleIcon={Plug} />
      <main className="max-w-2xl w-full mx-auto px-4 lg:px-10 py-6 lg:py-10 space-y-4">
        <p className="text-sm text-muted">
          Connect the inbox and calendar Vyris works from. Vyris never sends an email or changes your calendar without your OK.{" "}
          <Link href="/settings" className="text-brass hover:underline">
            Back to Settings
          </Link>
        </p>
        {error && (
          <div role="alert" className="text-sm text-red-600">
            {error}
          </div>
        )}
        {failed && <ErrorState message="Couldn't load your integrations." onRetry={() => void load()} />}
        {!s && !failed && <Panel className="p-6 text-sm text-muted">Loading…</Panel>}

        {s && g && o && (
          <>
            <Row
              name="Gmail"
              detail="Reads new email to suggest tasks and reply drafts. Sends only the replies you approve."
              badge={<Badge on={g.gmail} />}
              note={!g.gmail && g.calendar ? brokenNote : null}
            >
              <button onClick={() => setGoogle(["gmail", "calendar"])} disabled={busy !== null} className={g.gmail ? secondary : primary}>
                {g.gmail ? "Reconnect" : "Connect"}
              </button>
              {(g.gmail || g.calendar) && (
                <button onClick={() => void disconnect("google")} disabled={busy !== null} className="text-xs text-muted hover:text-red-600 px-2">
                  {busy === "google" ? "Disconnecting…" : "Disconnect"}
                </button>
              )}
            </Row>

            <Row
              name="Google Calendar"
              detail="Shows your meetings in Vyris and, if you turn on calendar sync, adds task deadlines."
              badge={<Badge on={g.calendar} />}
            >
              <button onClick={() => setGoogle(["calendar"])} disabled={busy !== null} className={g.calendar ? secondary : primary}>
                {g.calendar ? "Reconnect" : "Connect"}
              </button>
            </Row>

            <Row
              name="Outlook"
              detail="Microsoft 365 or Outlook.com mail and calendar, same as Gmail."
              badge={<Badge on={o.mail} label={o.configured ? undefined : "Coming soon"} />}
              note={o.configured && o.account && !o.mail ? brokenNote : null}
            >
              {o.configured && (
                <button onClick={() => connectOutlook("/settings/integrations")} disabled={busy !== null} className={o.mail ? secondary : primary}>
                  {o.mail ? "Reconnect" : "Connect"}
                </button>
              )}
              {o.configured && (o.mail || o.calendar) && (
                <button onClick={() => void disconnect("outlook")} disabled={busy !== null} className="text-xs text-muted hover:text-red-600 px-2">
                  {busy === "outlook" ? "Disconnecting…" : "Disconnect"}
                </button>
              )}
            </Row>

            <Row
              name="Calendar sync for tasks"
              detail={
                calendarConnected
                  ? "Adds your task deadlines to your Google or Outlook calendar."
                  : "Connect Google Calendar or Outlook first, then turn this on."
              }
              badge={<Badge on={s.taskCalendar.enabled} label={s.taskCalendar.enabled ? "On" : "Off"} />}
              note={s.taskCalendar.error ? `Last error: ${s.taskCalendar.error}` : null}
            >
              <button
                onClick={() => void toggleSync(!s.taskCalendar.enabled)}
                disabled={busy !== null || (!calendarConnected && !s.taskCalendar.enabled)}
                className={s.taskCalendar.enabled ? secondary : primary}
              >
                {busy === "sync" ? "Saving…" : s.taskCalendar.enabled ? "Turn off" : "Turn on"}
              </button>
            </Row>

            {s.mode === "STUDENT" && <MoodlePanel onSynced={() => {}} />}

            <Panel className="p-5">
              <h2 className="font-display text-lg mb-1">Notifications on this device</h2>
              <p className="text-xs text-muted mb-3">Push alerts for urgent email, mentions and your morning reminder.</p>
              <PushToggle />
            </Panel>
          </>
        )}
        <GoogleConnectDialog
          open={google !== null}
          onClose={closeGoogle}
          features={google ?? ["gmail", "calendar"]}
          returnTo="/settings/integrations"
        />
      </main>
    </div>
  );
}
