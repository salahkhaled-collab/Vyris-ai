import type { Metadata } from "next";
import Link from "next/link";
import { VyrisMark } from "@/components/ui/VyrisMark";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Vyris Privacy Policy and data handling disclosures.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-ink text-ink-text">
      <header className="max-w-4xl mx-auto pt-12 pb-6 px-6 flex items-center justify-between border-b border-line">
        <Link href="/" className="flex items-center gap-3 group">
          <VyrisMark size="md" className="transition-transform group-hover:scale-105" />
          <span className="font-display text-lg tracking-wide text-ink-text group-hover:text-brass transition-colors">
            Vyris
          </span>
        </Link>
        <a
          href={`${SITE_URL}/login`}
          className="text-[13px] text-muted hover:text-brass transition-colors"
        >
          &larr; Return to Login
        </a>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-16">
        <div className="bg-panel border border-line rounded-2xl p-8 lg:p-12 relative overflow-hidden shadow-xl">
          <svg
            className="absolute -right-24 -top-24 opacity-[0.04] animate-orbit-drift pointer-events-none"
            width="320"
            height="320"
            viewBox="0 0 320 320"
          >
            <circle cx="160" cy="160" r="150" fill="none" stroke="currentColor" strokeWidth="1" className="text-brass" />
            <circle cx="160" cy="160" r="110" fill="none" stroke="currentColor" strokeWidth="1" className="text-brass" />
            <circle cx="160" cy="10" r="5" fill="currentColor" className="text-brass" />
          </svg>

          <h1 className="font-display text-4xl mb-2 text-ink-text">Privacy Policy</h1>
          <p className="text-muted text-[13px] mb-10">
            Last updated: 17 December 2026
          </p>

          <div className="text-sm leading-relaxed text-ink-text/80 space-y-6">
            <p>
              Vyris (&quot;we,&quot; &quot;us,&quot; &quot;our&quot;) provides an AI-powered chief of staff
              application. This policy explains what data we collect, why, and how
              it&apos;s handled. It applies to the Vyris web application at{" "}
              <a href="https://vyris.app" className="text-brass hover:underline">
                https://vyris.app
              </a>.
            </p>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              1. Information we collect
            </h2>

            <div className="space-y-4">
              <h3 className="font-medium text-base text-ink-text mt-6">Account information</h3>
              <p>
                When you create an account, we collect your name, email address, and
                (if you sign up with email/password) a securely hashed password. We
                never store your password in plain text.
              </p>

              <h3 className="font-medium text-base text-ink-text mt-6">Google account data</h3>
              <p>
                Signing in with Google asks only for your basic profile. Gmail and
                Calendar access is asked for separately, only when you click Connect
                for that feature, and you can approve or decline each permission on
                Google&apos;s screen. These are the permissions Vyris can ask for and
                what each one is used for:
              </p>
              <ul className="space-y-3 pl-4 border-l border-brass-soft">
                <li className="relative pl-5">
                  <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                  <strong className="text-ink-text">Basic profile and email address</strong> (openid, email,
                  profile) &mdash; to create your account and sign you in.
                </li>
                <li className="relative pl-5">
                  <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                  <strong className="text-ink-text">Read your Gmail</strong> (gmail.readonly) &mdash; to show your
                  inbox inside Vyris, sort it by priority, summarize a thread and draft a
                  reply when you ask, find emails you haven&apos;t answered for your morning
                  brief, pull related emails into a meeting brief, and let the assistant
                  look up emails when you ask it to.
                </li>
                <li className="relative pl-5">
                  <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                  <strong className="text-ink-text">Send email from your Gmail</strong> (gmail.send) &mdash; to send
                  an email or reply when you click Send (Vyris drafts replies but never
                  sends one without you), and to email your morning brief and your
                  automation alerts to your own address.
                </li>
                <li className="relative pl-5">
                  <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                  <strong className="text-ink-text">Manage your Google Calendar</strong> (calendar) &mdash; to show
                  your schedule, to add the meetings, reminders and focus-time blocks you
                  create in Vyris, and to delete an event when you click Delete and
                  confirm. Vyris does not change or delete events on its own.
                </li>
                <li className="relative pl-5">
                  <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                  <strong className="text-ink-text">Change labels in your Gmail</strong> (gmail.modify, optional)
                  &mdash; asked for only if you turn on Gmail labels. Vyris creates its own
                  labels (Vyris/Urgent, Vyris/Needs reply, Vyris/FYI, Vyris/Low) and adds or
                  removes them on your messages so its priorities show in Gmail too. It
                  does not archive, delete, mark as read or move your email.
                </li>
              </ul>
              <p className="mt-4">
                <strong className="text-ink-text">What we keep.</strong> Your emails and calendar events are
                read from Google when you use a feature; we do not keep a copy of your
                mailbox or calendar in our database. We do store what you choose to
                save: an email thread you add to a project (its subject, sender and a
                short snippet, not the full body), promises you track from an email
                (the promise text and the Gmail thread id), and your conversations with
                the Vyris assistant, which can include details from your email or
                calendar that the assistant looked up. Inbox priorities are also kept in
                your own browser so the inbox loads faster.
              </p>
              <p className="mt-4">
                We store the OAuth access and refresh tokens for your Google connection
                in our database so Vyris can keep working (including the morning brief)
                without asking you to sign in again. These tokens are never shared with
                third parties.
              </p>
              <p className="mt-4">
                <strong className="text-ink-text">AI processing.</strong> To sort your inbox, summarize threads,
                draft replies and prepare meeting and morning briefs, the email and
                calendar content needed for that task is sent to our AI model provider,
                Groq, which runs the model and returns the result. It is sent only to
                provide the feature you are using, and we do not use your Google data to
                train AI models.
              </p>
              <p className="mt-4">
                Vyris&apos;s use and transfer of information received from Google APIs to
                any other app will adhere to the{" "}
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brass hover:underline"
                >
                  Google API Services User Data Policy
                </a>
                , including the Limited Use requirements.
              </p>

              <h3 className="font-medium text-base text-ink-text mt-6">Microsoft (Outlook) account data</h3>
              <p>
                Outlook can only be connected to a Vyris account you are already signed in to;
                it can&apos;t be used to create an account or to sign in. If you choose Connect
                Outlook, Vyris asks Microsoft for this access, shown on Microsoft&apos;s
                screen: your basic profile (User.Read); your email (Mail.Read) to show your
                inbox, open a message, and summarise or sort it; sending email (Mail.Send),
                used only when you press Send on an email you approved and to send your own
                morning brief and alerts to your own address; and your calendar
                (Calendars.Read and Calendars.ReadWrite) to show your schedule, add or delete
                events you ask for, and add your study deadlines if you use the Study page.
                Vyris never deletes Outlook email and only changes calendar events it created
                or that you ask it to.
              </p>
              <p className="mt-4">
                As with Google, the content of your email and calendar is read from Microsoft
                when you use a feature; we do not keep a copy of it. We do store the access and
                refresh tokens for your Microsoft connection, the sign-in token Microsoft returns
                with them (which contains your name and email address), and, if you track a
                promise from an email, the promise text and the conversation id. These are
                deleted when you delete your account. When you sort or summarise your inbox or
                ask the assistant about an email, the text needed for that request is sent to
                Groq, as described above, and is not used to train AI models.
              </p>

              <h3 className="font-medium text-base text-ink-text mt-6">Content you create</h3>
              <p>
                Projects, tasks, contacts, documents, and team messages you create
                within Vyris are stored in our database for as long as your account
                remains active.
              </p>
            </div>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              2. How we use your information
            </h2>
            <ul className="space-y-3 pl-4 border-l border-brass-soft">
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                To provide and operate the Vyris application.
              </li>
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                To populate your Command Center with your real calendar and inbox data.
              </li>
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                To authenticate you and maintain your session.
              </li>
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                To communicate with you about your account, if necessary.
              </li>
            </ul>
            <p className="mt-4">
              We do not sell your data. We do not use your Google data to train AI
              models or for advertising, and we do not share it with third parties
              except as needed to run the service: our hosting provider (Vercel), our
              database provider (Neon), our AI model provider (Groq) for the AI
              features described above, and our email delivery provider (Resend),
              which sends your morning brief and alerts to your own address if neither
              Gmail nor Outlook is connected. If you buy a paid plan, Paddle, our merchant
              of record, collects your payment details directly; we only receive your
              subscription status and Paddle customer ID.
            </p>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              3. Data storage and security
            </h2>
            <p>
              Your data is stored on Neon PostgreSQL with industry-standard encryption in
              transit. Passwords are hashed before storage and are never
              recoverable by us in plain text.
            </p>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              4. Your rights and choices
            </h2>
            <ul className="space-y-3 pl-4 border-l border-brass-soft">
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                You can revoke Vyris&apos;s access to your Google account at any time
                from your{" "}
                <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-brass hover:underline">
                  Google Account permissions page
                </a>.
              </li>
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                You can revoke Vyris&apos;s access to your Microsoft account at any time: for a
                personal account on the{" "}
                <a href="https://account.live.com/consent/Manage" target="_blank" rel="noopener noreferrer" className="text-brass hover:underline">
                  Microsoft app permissions page
                </a>
                , and for a work or school account on{" "}
                <a href="https://myapps.microsoft.com" target="_blank" rel="noopener noreferrer" className="text-brass hover:underline">
                  My Apps
                </a>
                .
              </li>
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                You can delete your Vyris account at any time from Settings. This
                permanently removes your account and the data you own, including your
                stored Google tokens, saved emails, tracked promises and assistant
                conversations. To also remove Vyris from your Google account, revoke its
                access on the Google page above. You can also ask us to delete your data at{" "}
                <a href="mailto:support@vyris.app" className="text-brass hover:underline">
                  support@vyris.app
                </a>.
              </li>
              <li className="relative pl-5">
                <span className="absolute left-0 top-2 w-1.5 h-1.5 rounded-full bg-brass" />
                You can export or review your data by contacting us at the same address.
              </li>
            </ul>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              5. Children&apos;s privacy
            </h2>
            <p>
              Vyris is not directed at, and does not knowingly collect data from,
              anyone under 18.
            </p>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              6. Changes to this policy
            </h2>
            <p>
              We&apos;ll update this page if our data practices change and update the
              &quot;Last updated&quot; date above. Material changes affecting Google user
              data will be reflected here before they take effect.
            </p>

            <h2 className="font-display text-2xl text-ink-text mt-12 mb-4 border-b border-line pb-2">
              7. Contact
            </h2>
            <p>
              Questions about this policy:{" "}
              <a href="mailto:support@vyris.app" className="text-brass hover:underline">
                support@vyris.app
              </a>.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
