import type { Metadata } from "next";
import { WaitlistPage } from "@/components/marketing/WaitlistPage";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "Get started free",
  description:
    "Vyris is an AI chief of staff for founders who run the business themselves. It sorts your inbox, briefs you before meetings and chases stuck work. Sign up free and start today.",
  // Same page as "/": point search engines at one address.
  alternates: { canonical: "/" },
};

export default function Waitlist() {
  // Absolute links: the waitlist proxy serves this page but has no /signup or /login.
  return <WaitlistPage appUrl={SITE_URL} />;
}
