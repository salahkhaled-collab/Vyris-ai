"use client";

import { useCallback, useEffect, useState } from "react";
import { Panel } from "@/components/ui/Panel";
import { cn } from "@/lib/utils";
import { RefreshCw } from "lucide-react";

type Status = { connected: false } | { connected: true; host: string; lastSyncAt: string | null; lastError: string | null };

const AUTO_SYNC_MS = 3 * 60 * 60 * 1000;
const input =
  "bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass";
const QUIET_BTN = "px-3 py-1.5 rounded-lg text-xs border border-line text-muted hover:text-ink-text disabled:opacity-50 whitespace-nowrap";

function ago(iso: string | null): string {
  if (!iso) return "never";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

function summary(r: { added: number; updated: number }): string {
  if (!r.added && !r.updated) return "Up to date. Nothing new on Moodle.";
  return `Added ${r.added} and updated ${r.updated} from Moodle.`;
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? "Something went wrong. Try again.");
  return data;
}

export function MoodlePanel({ onSynced }: { onSynced: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => call("/api/moodle", "GET").then((s: Status) => setStatus(s)), []);

  const sync = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setNote(summary(await call("/api/moodle/sync", "POST")));
      onSynced();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't sync Moodle.");
    } finally {
      setBusy(false);
      void refresh().catch(() => {});
    }
  }, [onSynced, refresh]);

  useEffect(() => {
    call("/api/moodle", "GET")
      .then((s: Status) => {
        setStatus(s);
        if (s.connected && (!s.lastSyncAt || Date.now() - new Date(s.lastSyncAt).getTime() > AUTO_SYNC_MS)) void sync();
      })
      .catch(() => setStatus({ connected: false }));
  }, []);

  async function connect() {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      setNote(summary(await call("/api/moodle", "PUT", { url })));
      setUrl("");
      onSynced();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't connect Moodle.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      await call("/api/moodle", "DELETE");
      setNote("Moodle disconnected. Assignments already brought in stay here.");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't disconnect.");
    } finally {
      setBusy(false);
    }
  }

  if (!status) return null;

  return (
    <Panel className="p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg">Moodle</h2>
          {status.connected ? (
            <div className="text-xs text-muted break-words">
              Connected to {status.host} · Synced {ago(status.lastSyncAt)}
            </div>
          ) : (
            <div className="text-xs text-muted">Bring your Moodle deadlines and courses in automatically.</div>
          )}
        </div>
        {status.connected && (
          <div className="flex items-center gap-2">
            <button onClick={() => void sync()} disabled={busy} className={cn(QUIET_BTN, "flex items-center gap-1.5")}>
              <RefreshCw className={cn("w-3.5 h-3.5", busy && "animate-spin")} strokeWidth={1.75} />
              Sync now
            </button>
            <button onClick={() => void disconnect()} disabled={busy} className={QUIET_BTN}>
              Disconnect
            </button>
          </div>
        )}
      </div>

      {!status.connected && (
        <>
          <button onClick={() => setHelp((h) => !h)} aria-expanded={help} className="sm:hidden text-xs text-brass font-medium">
            {help ? "Hide steps" : "How do I get the link?"}
          </button>
          <ol className={cn("text-xs text-muted list-decimal pl-4 space-y-0.5", !help && "hidden sm:block")}>
            <li>In Moodle, open Calendar.</li>
            <li>Click Import or export calendars, then Export calendar.</li>
            <li>Pick All events and Recent and next 60 days.</li>
            <li>Click Get calendar URL, copy the link and paste it here.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void connect()}
              placeholder="Paste your Moodle calendar link"
              aria-label="Moodle calendar link"
              className={cn(input, "flex-1 min-w-[12rem]")}
            />
            <button
              onClick={() => void connect()}
              disabled={!url.trim() || busy}
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? "Connecting…" : "Connect"}
            </button>
          </div>
        </>
      )}

      {(error || (status.connected && status.lastError && !note)) && (
        <div className="text-xs text-red-500" role="alert">
          {error ?? (status.connected ? status.lastError : null)}
        </div>
      )}
      {note && !error && <div className="text-xs text-muted">{note}</div>}
    </Panel>
  );
}
