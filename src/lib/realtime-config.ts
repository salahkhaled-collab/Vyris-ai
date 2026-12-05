// src/lib/realtime-config.ts
//
// Live co-editing settings (ADR 0003 increment 3). Pure, so the API route and
// tests share it: is the realtime server configured, and each person's colour.

/** Muted colours already used in the app, for cursors and presence dots. */
export const PRESENCE_COLORS = ["#6e2f3a", "#2f7d54", "#9c8f7d", "#5b5146", "#b42318", "#1e1a15"] as const;

/** The same user always gets the same colour. */
export function presenceColor(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return PRESENCE_COLORS[h % PRESENCE_COLORS.length];
}

/** { url, secret } when both settings are present and the secret is long enough; otherwise null. */
export function realtimeConfig(env: { REALTIME_SECRET?: string; NEXT_PUBLIC_REALTIME_URL?: string }): { url: string; secret: string } | null {
  const secret = env.REALTIME_SECRET ?? "";
  const url = (env.NEXT_PUBLIC_REALTIME_URL ?? "").trim();
  if (secret.length < 32 || !/^wss?:\/\/\S+$/i.test(url)) return null;
  return { url, secret };
}
