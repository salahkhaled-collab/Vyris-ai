export const BASE_GOOGLE_SCOPES = ["openid", "email", "profile"] as const;

export const GOOGLE_FEATURE_SCOPES = {
  gmail: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"],
  calendar: ["https://www.googleapis.com/auth/calendar"],
  gmail_labels: ["https://www.googleapis.com/auth/gmail.modify"],
} as const;

export type GoogleFeature = keyof typeof GOOGLE_FEATURE_SCOPES;

export const REQUIRED_SCOPES = {
  gmail: ["https://www.googleapis.com/auth/gmail.readonly"],
  gmail_send: ["https://www.googleapis.com/auth/gmail.send"],
  calendar: ["https://www.googleapis.com/auth/calendar"],
  gmail_labels: ["https://www.googleapis.com/auth/gmail.modify"],
} as const;

export type GoogleNeed = keyof typeof REQUIRED_SCOPES;

export function hasFeatureScopes(granted: string | null | undefined, need: GoogleNeed): boolean {
  const set = new Set((granted ?? "").split(/\s+/).filter(Boolean));
  return REQUIRED_SCOPES[need].every((s) => set.has(s));
}

export function coversScopes(next: string | null | undefined, previous: string | null | undefined): boolean {
  const have = new Set((next ?? "").split(/\s+/).filter(Boolean));
  return (previous ?? "").split(/\s+/).filter(Boolean).every((s) => have.has(s));
}

export function hasAnyFeatureScope(granted: string | null | undefined): boolean {
  const set = new Set((granted ?? "").split(/\s+/).filter(Boolean));
  return Object.values(GOOGLE_FEATURE_SCOPES).some((scopes) => scopes.some((s) => set.has(s)));
}

export function shouldReplaceGrant(stored: string | null | undefined, incoming: string | null | undefined): boolean {
  return hasAnyFeatureScope(incoming) || !hasAnyFeatureScope(stored);
}

export function connectParams(feature: GoogleFeature | GoogleFeature[]): Record<string, string> {
  const features = Array.isArray(feature) ? feature : [feature];
  const scopes = Array.from(new Set(features.flatMap((f) => GOOGLE_FEATURE_SCOPES[f])));
  return {
    scope: [...BASE_GOOGLE_SCOPES, ...scopes].join(" "),
    include_granted_scopes: "true",
    access_type: "offline",
    prompt: "consent",
  };
}
