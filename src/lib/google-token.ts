import { prisma } from "@/lib/prisma";
import { BASE_GOOGLE_SCOPES, hasFeatureScopes, type GoogleNeed } from "@/lib/google-scopes";

export async function getGoogleAccessToken(
  userId: string,
  need?: GoogleNeed,
  opts: { forceRefresh?: boolean } = {}
): Promise<{
  accessToken: string | null;
  error?: "no_account" | "missing_scope" | "no_refresh_token" | "refresh_failed";
}> {
  const account = await prisma.account.findFirst({
    where: { userId, provider: "google" },
  });

  if (!account) {
    return { accessToken: null, error: "no_account" };
  }

  if (need && account.scope && !hasFeatureScopes(account.scope, need)) {
    return { accessToken: null, error: "missing_scope" };
  }

  const now = Math.floor(Date.now() / 1000);
  const isExpired = !account.expires_at || account.expires_at < now + 60;

  if (!isExpired && account.access_token && !opts.forceRefresh) {
    return { accessToken: account.access_token };
  }

  if (!account.refresh_token) {
    return { accessToken: null, error: "no_refresh_token" };
  }

  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID as string,
        client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
        grant_type: "refresh_token",
        refresh_token: account.refresh_token,
      }),
    });

    const refreshed = await response.json();
    if (!response.ok) throw refreshed;

    await prisma.account.update({
      where: { id: account.id },
      data: {
        access_token: refreshed.access_token,
        expires_at: Math.floor(Date.now() / 1000) + refreshed.expires_in,
        refresh_token: refreshed.refresh_token ?? account.refresh_token,
      },
    });

    return { accessToken: refreshed.access_token };
  } catch (err) {
    console.error("Failed to refresh Google access token:", err);
    if ((err as { error?: unknown } | null)?.error === "invalid_grant") {
      await prisma.account
        .update({ where: { id: account.id }, data: { scope: BASE_GOOGLE_SCOPES.join(" "), access_token: null } })
        .catch(() => {});
      return { accessToken: null, error: "missing_scope" };
    }
    return { accessToken: null, error: "refresh_failed" };
  }
}

export class GoogleReconnectNeeded extends Error {
  constructor() {
    super("Your Google connection stopped working. Click Connect to reconnect.");
  }
}

export type GoogleTokenError = "no_account" | "missing_scope" | "no_refresh_token" | "refresh_failed";

function isUnauthorized(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { status?: unknown }).status === 401;
}

export async function markGoogleConnectionBroken(userId: string): Promise<void> {
  console.warn(`[google] connection marked broken for user ${userId}`);
  await prisma.account
    .updateMany({
      where: { userId, provider: "google" },
      data: { scope: BASE_GOOGLE_SCOPES.join(" "), access_token: null },
    })
    .catch((e: unknown) => console.error("[google] could not mark connection broken:", e));
}

export async function withGoogleToken<T>(
  userId: string,
  need: GoogleNeed,
  run: (accessToken: string) => Promise<T>
): Promise<{ value: T } | { error: GoogleTokenError }> {
  const first = await getGoogleAccessToken(userId, need);
  if (!first.accessToken) return { error: first.error ?? "no_account" };
  try {
    return { value: await run(first.accessToken) };
  } catch (err) {
    if (!isUnauthorized(err)) throw err;
  }
  console.warn(`[google] token rejected for user ${userId}; refreshing once`);
  const retry = await getGoogleAccessToken(userId, need, { forceRefresh: true });
  if (!retry.accessToken) {
    await markGoogleConnectionBroken(userId);
    throw new GoogleReconnectNeeded();
  }
  try {
    return { value: await run(retry.accessToken) };
  } catch (err) {
    if (!isUnauthorized(err)) throw err;
    await markGoogleConnectionBroken(userId);
    throw new GoogleReconnectNeeded();
  }
}

export function googleConnectMessage(error: GoogleTokenError | "reconnect", what: string): string {
  return error === "reconnect" || error === "no_refresh_token" || error === "refresh_failed"
    ? "Your Google connection stopped working. Click Connect to reconnect."
    : `Connect Gmail to ${what}.`;
}
