import { prisma } from "@/lib/prisma";
import { BASE_GOOGLE_SCOPES, hasFeatureScopes, type GoogleNeed } from "@/lib/google-scopes";

/**
 * Returns a valid Google access token for the given user, refreshing it
 * via Google's OAuth endpoint if expired. Updates the stored Account
 * record with the new token/expiry. Used by both the Calendar and
 * Gmail routes since they share the same Google account connection.
 *
 * Returns null if the user has no Google account linked, if the account was
 * never granted the feature passed in `need` (sign-in only asks for profile
 * scopes), or if the refresh fails (e.g. the user revoked access).
 */
export async function getGoogleAccessToken(
  userId: string,
  need?: GoogleNeed,
  /** Refresh even if the stored token looks valid: Google just rejected it (401). */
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

  // A null scope is unknown (older rows), not "none": let the API call decide.
  if (need && account.scope && !hasFeatureScopes(account.scope, need)) {
    return { accessToken: null, error: "missing_scope" };
  }

  const now = Math.floor(Date.now() / 1000);
  // Refresh a minute early so a token can't expire in the middle of a request.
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
    // The grant is dead (expired or revoked at Google). Forget its Gmail and
    // Calendar scopes so the app asks to reconnect instead of retrying forever.
    if ((err as { error?: unknown } | null)?.error === "invalid_grant") {
      await prisma.account
        .update({ where: { id: account.id }, data: { scope: BASE_GOOGLE_SCOPES.join(" "), access_token: null } })
        .catch(() => {});
      return { accessToken: null, error: "missing_scope" };
    }
    return { accessToken: null, error: "refresh_failed" };
  }
}

/** A Google API call failed because Google rejected the connection; the user must reconnect. */
export class GoogleReconnectNeeded extends Error {
  constructor() {
    super("Your Google connection stopped working. Click Connect to reconnect.");
  }
}

export type GoogleTokenError = "no_account" | "missing_scope" | "no_refresh_token" | "refresh_failed";

function isUnauthorized(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { status?: unknown }).status === 401;
}

/**
 * Forget a dead Google connection's Gmail/Calendar scopes, so every screen shows
 * Connect and background jobs skip this user instead of failing every day.
 * Sign-in itself keeps working (it only needs the base scopes).
 */
export async function markGoogleConnectionBroken(userId: string): Promise<void> {
  // Internal id only (no email): lets the logs show whether the same user is marked broken again day after day.
  console.warn(`[google] connection marked broken for user ${userId}`);
  await prisma.account
    .updateMany({
      where: { userId, provider: "google" },
      data: { scope: BASE_GOOGLE_SCOPES.join(" "), access_token: null },
    })
    .catch((e: unknown) => console.error("[google] could not mark connection broken:", e));
}

/**
 * Run Google API work with the user's token. When Google rejects a token that
 * looked valid (401: revoked, password changed, access removed), refresh once
 * and retry. If it's still rejected, mark the connection broken and throw
 * GoogleReconnectNeeded. `run` must throw an error with `status: 401` on a
 * rejected token (GmailError does).
 *
 * Returns `{ error }` when there's no usable token at all (never connected,
 * feature not granted, or refresh failed), so callers can say "Connect".
 */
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
    // The refresh failed for good (an invalid_grant already cleared the scopes).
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

/** The message to show for a missing/broken Google connection. */
export function googleConnectMessage(error: GoogleTokenError | "reconnect", what: string): string {
  return error === "reconnect" || error === "no_refresh_token" || error === "refresh_failed"
    ? "Your Google connection stopped working. Click Connect to reconnect."
    : `Connect Gmail to ${what}.`;
}
