export const PRESENCE_COLORS = ["#6e2f3a", "#2f7d54", "#9c8f7d", "#5b5146", "#b42318", "#1e1a15"] as const;

export function presenceColor(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return PRESENCE_COLORS[h % PRESENCE_COLORS.length];
}

export function realtimeConfig(env: { REALTIME_SECRET?: string; NEXT_PUBLIC_REALTIME_URL?: string }): { url: string; secret: string } | null {
  const secret = env.REALTIME_SECRET ?? "";
  const url = (env.NEXT_PUBLIC_REALTIME_URL ?? "").trim();
  if (secret.length < 32 || !/^wss?:\/\/\S+$/i.test(url)) return null;
  return { url, secret };
}
