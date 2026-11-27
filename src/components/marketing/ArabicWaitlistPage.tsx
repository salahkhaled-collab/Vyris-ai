"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, Handshake, Inbox, Languages, ShieldCheck, Sunrise } from "lucide-react";
import { VyrisMark } from "@/components/ui/VyrisMark";

// Arabic homepage (RTL). Sends visitors to sign up, like the English page.

const features = [
  { icon: Inbox, title: "بريد بيرتب نفسه", body: "Vyris بيقرأ الإيميلات الأول ويقسمها: عاجل، محتاج رد، شغل، أو مش مهم. وبيكتب الردود بأسلوبك." },
  { icon: Languages, title: "بالعربي زي الإنجليزي", body: "العميل كتبلك بالعربي؟ الرد بيتكتب بالعربي، وبالمصري لو هو كاتب مصري. واسأل Vyris أي حاجة بالعربي." },
  { icon: Handshake, title: "بيفتكر وعودك", body: "«هبعتهولك يوم الخميس». Vyris بيلقط الوعود من الإيميلات، وينبهك قبل ما تتأخر." },
  { icon: Sunrise, title: "ملخص كل صباح", body: "إيميل واحد الصبح فيه أهم ٣ حاجات النهارده، اجتماعاتك، ومين مستني ردك." },
  { icon: CalendarClock, title: "جاهز لكل اجتماع", body: "قبل أي اجتماع تعرف مين جاي، إيه المفتوح معاه، وإيه اللي محتاج تتكلم فيه." },
  { icon: ShieldCheck, title: "القرار في إيدك", body: "Vyris بيقترح ويكتب، وإنت اللي بتوافق. مفيش إيميل بيتبعت من غير موافقتك." },
];

const faq = [
  { q: "يعني إيه Vyris؟", a: "مدير مكتب بالذكاء الاصطناعي لأصحاب الشركات اللي بيديروا كل حاجة بنفسهم: البريد، الاجتماعات، المتابعات، والمشاريع في مكان واحد." },
  { q: "بيشتغل بالعربي فعلاً؟", a: "أيوه. بيقرأ الإيميلات العربي، وبيكتب الرد بنفس لغة الشخص اللي كتبلك، وتقدر تكلمه بالعربي في الشات. الواجهة نفسها لسه بالإنجليزي." },
  { q: "هل بيبعت إيميلات لوحده؟", a: "لأ. بيكتب الرد وإنت بتوافق على كل رد قبل ما يتبعت. وبيقرأ Gmail والـ Calendar بس لو إنت وصلتهم، وتقدر تفصلهم في أي وقت." },
  { q: "هيتكلف كام؟", a: "Vyris مجاني دلوقتي وإحنا لسه في البداية. هنقولك قبل ما أي حاجة تتغير، ومفيش أي فلوس هتتدفع من غير ما نسألك." },
];

/**
 * Arabic (RTL) homepage. `appUrl` prefixes the sign-up and log-in links: the
 * waitlist proxy serves this page but has no /signup or /login of its own.
 */
export function ArabicWaitlistPage({ appUrl = "" }: { appUrl?: string } = {}) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-screen overflow-x-hidden bg-ink text-ink-text">
      <header className="sticky top-0 z-40 border-b border-line bg-ink/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/waitlist/ar" className="flex items-center gap-3">
            <VyrisMark size="md" />
            <span className="text-lg font-semibold">Vyris</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/waitlist" lang="en" className="text-sm text-muted hover:text-ink-text">
              English
            </Link>
            <Link href={`${appUrl}/login`} className="hidden text-sm text-muted hover:text-ink-text sm:inline">
              تسجيل الدخول
            </Link>
            <Link href={`${appUrl}/signup`} className="rounded-full bg-brass px-4 py-2 text-sm font-semibold text-white">
              ابدأ مجاناً
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl gap-12 px-6 pb-16 pt-14 lg:grid-cols-2 lg:items-center lg:pt-20">
          <div>
            <div className="text-xs font-medium text-brass">مدير مكتب بالذكاء الاصطناعي</div>
            <h1 className="mt-4 text-4xl font-bold leading-[1.3] sm:text-5xl">
              الشركات الكبيرة عندها مدير مكتب.
              <span className="mt-2 block text-brass">دلوقتي إنت كمان.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
              Vyris بيرتب بريدك، بيكتب الردود بالعربي والإنجليزي، بيفتكر الوعود اللي وعدتها، وبيبعتلك كل صباح أهم حاجات
              النهارده. معمول لأصحاب الشركات في مصر والخليج.
            </p>
          </div>
          <div id="join" className="scroll-mt-24 rounded-2xl border border-line bg-panel p-6 shadow-xl sm:p-8">
            <h2 className="text-xl font-semibold">ابدأ استخدم Vyris النهارده</h2>
            <p className="mb-5 mt-1 text-sm text-muted">اعمل حسابك في أقل من دقيقة، ووصّل Gmail والـ Calendar وقت ما تحب.</p>
            <div className="space-y-4">
              <Link
                href={`${appUrl}/signup`}
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-brass px-6 py-3.5 text-sm font-semibold text-white transition-transform hover:-translate-y-0.5"
              >
                ابدأ مجاناً
                <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" strokeWidth={2} />
              </Link>
              <p className="text-xs text-muted">
                مجاني دلوقتي وإحنا لسه في البداية. عندك حساب؟{" "}
                <Link href={`${appUrl}/login`} className="underline underline-offset-2">
                  سجّل دخول
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        <section className="border-t border-line bg-panel/40">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl">بيعمل إيه بالظبط؟</h2>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <div key={f.title} className="rounded-2xl border border-line bg-panel p-6">
                  <f.icon className="h-5 w-5 text-brass" strokeWidth={1.75} />
                  <h3 className="mt-4 font-semibold">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-6 py-16">
          <h2 className="text-3xl font-bold sm:text-4xl">أسئلة وإجابات</h2>
          <div className="mt-8 divide-y divide-line rounded-2xl border border-line bg-panel">
            {faq.map((item, i) => (
              <div key={item.q}>
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                  className="flex w-full items-center justify-between gap-4 px-6 py-5 text-right font-medium"
                >
                  {item.q}
                  <span className="text-muted" aria-hidden>
                    {openFaq === i ? "−" : "+"}
                  </span>
                </button>
                {openFaq === i && <p className="px-6 pb-5 text-sm leading-relaxed text-muted">{item.a}</p>}
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-6 pb-20 text-center">
          <h2 className="text-2xl font-bold sm:text-3xl">جاهز تستلم وقتك تاني؟</h2>
          <Link href={`${appUrl}/signup`} className="mt-6 inline-block rounded-full bg-brass px-6 py-3 text-sm font-semibold text-white">
            ابدأ مجاناً
          </Link>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-xs text-muted">
          <span>© Vyris</span>
          <div className="flex gap-4">
            <Link href="/privacy">الخصوصية</Link>
            <Link href="/terms">الشروط</Link>
            <Link href={`${appUrl}/login`}>تسجيل الدخول</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
