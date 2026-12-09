export const CONSENT_KEY = "vyris-cookie-consent";

type Gtag = (...args: unknown[]) => void;

function gtag(): Gtag | null {
  if (typeof window === "undefined") return null;
  const g = (window as unknown as { gtag?: Gtag }).gtag;
  return typeof g === "function" ? g : null;
}

export type FunnelEvent =
  | "waitlist_join"
  | "sign_up"
  | "onboarding_complete"
  | "connect_gmail_click"
  | "connect_calendar_click"
  | "digest_enabled"
  | "connect_google_click"
  | "google_connect_continue"
  | "brief_sent_now"
  | "push_enabled"
  | "ai_rate_limited";

export function track(event: FunnelEvent, params: Record<string, string | number> = {}): void {
  gtag()?.("event", event, params);
}

export function updateConsent(accepted: boolean): void {
  gtag()?.("consent", "update", { analytics_storage: accepted ? "granted" : "denied" });
}
