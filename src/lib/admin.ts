import { prisma } from "@/lib/prisma";

export function adminEmails(raw: string | undefined = process.env.ADMIN_EMAILS): string[] {
  return (raw ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined, raw?: string): boolean {
  if (!email) return false;
  return adminEmails(raw).includes(email.trim().toLowerCase());
}

export function googleVerifiedEmail(idToken: string | null | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return claims?.email_verified === true && typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export interface AdminCandidate {
  email: string | null;
  emailVerified: Date | null;
  accounts: { provider: string; id_token: string | null }[];
}

export function hasVerifiedEmail(user: AdminCandidate): boolean {
  if (!user.email) return false;
  if (user.emailVerified) return true;
  const email = user.email.trim().toLowerCase();
  return user.accounts.some((a) => a.provider === "google" && googleVerifiedEmail(a.id_token) === email);
}

export function isAdminCandidate(user: AdminCandidate | null | undefined, raw?: string): boolean {
  return !!user && isAdminEmail(user.email, raw) && hasVerifiedEmail(user);
}

export async function isAdminUser(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true, accounts: { select: { provider: true, id_token: true } } },
  });
  return isAdminCandidate(user);
}

export function csvCell(value: string | null | undefined): string {
  let v = value ?? "";
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}
