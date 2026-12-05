// src/lib/realtime-token.ts
//
// Short-lived pass for one live co-editing session on one Doc (ADR 0003
// increment 3). The Next.js API issues it only after checking docAccessWhere;
// the realtime server (realtime/server.ts) verifies it. Shared by both, so it
// imports nothing but node:crypto (no path aliases).
//
// Format: base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload)).

import { createHmac, timingSafeEqual } from "node:crypto";

export interface RealtimeClaims {
  /** user id */
  u: string;
  /** display name for cursors and presence */
  n: string;
  /** doc id (the Hocuspocus document name) */
  d: string;
  /** expiry, seconds since epoch */
  exp: number;
}

export const REALTIME_TOKEN_TTL_S = 10 * 60;

const b64 = (buf: Buffer) => buf.toString("base64url");

export function signRealtimeToken(claims: Omit<RealtimeClaims, "exp">, secret: string, now = Date.now()): string {
  if (!secret || secret.length < 32) throw new Error("REALTIME_SECRET must be at least 32 characters");
  const payload = b64(Buffer.from(JSON.stringify({ ...claims, exp: Math.floor(now / 1000) + REALTIME_TOKEN_TTL_S })));
  const sig = b64(createHmac("sha256", secret).update(payload).digest());
  return `${payload}.${sig}`;
}

/** The claims if the token is genuine, unexpired and for `docId`; otherwise null. */
export function verifyRealtimeToken(token: unknown, docId: string, secret: string, now = Date.now()): RealtimeClaims | null {
  if (typeof token !== "string" || !secret || secret.length < 32) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const want = createHmac("sha256", secret).update(payload).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let c: RealtimeClaims;
  try {
    c = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof c?.u !== "string" || typeof c?.d !== "string" || typeof c?.exp !== "number") return null;
  if (c.d !== docId || c.exp * 1000 <= now) return null;
  return { u: c.u, n: typeof c.n === "string" ? c.n.slice(0, 80) : "Someone", d: c.d, exp: c.exp };
}
