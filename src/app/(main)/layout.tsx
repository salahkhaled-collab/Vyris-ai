import { Suspense } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { AuthErrorNotice } from "@/components/auth/AuthErrorNotice";
import { MobileNav } from "@/components/layout/MobileNav";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { GlobalAIChat } from "@/components/layout/GlobalAIChat";
import { ActivityPing } from "@/components/layout/ActivityPing";
import { DemoBanner } from "@/components/demo/DemoBanner";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-dvh overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-brass focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>
      <Sidebar />
      <div
        id="main-content"
        tabIndex={-1}
        className="flex-1 flex flex-col min-w-0 overflow-hidden pb-16 lg:pb-0 [&_main]:pb-24 lg:[&_main]:pb-28 focus:outline-none"
      >
        <Suspense fallback={null}>
          <AuthErrorNotice connect />
        </Suspense>
        <DemoBanner />
        {children}
      </div>
      <MobileNav />
      <CommandPalette />
      <GlobalAIChat />
      <ActivityPing />
    </div>
  );
}
