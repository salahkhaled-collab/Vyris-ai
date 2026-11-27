import type { Metadata } from "next";
import { ArabicWaitlistPage } from "@/components/marketing/ArabicWaitlistPage";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "ابدأ مجاناً",
  description:
    "Vyris مدير مكتب بالذكاء الاصطناعي لأصحاب الشركات: يرتب بريدك، يكتب الردود بالعربي والإنجليزي، يفتكر وعودك، ويبعتلك كل صباح أهم حاجات اليوم.",
  alternates: { canonical: "/waitlist/ar", languages: { en: "/", ar: "/waitlist/ar" } },
};

export default function ArabicWaitlist() {
  // Absolute links: the waitlist proxy serves this page but has no /signup or /login.
  return <ArabicWaitlistPage appUrl={SITE_URL} />;
}
