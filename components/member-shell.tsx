import type { ReactNode } from "react";
import { AttentionBell } from "@/components/attention-bell";
import { ClockButton, ClockProvider } from "@/components/clock";
import { MobileMenu, Sidebar } from "@/components/sidebar";
import { TimeZonePrompt } from "@/components/time-zone-prompt";
import { APP_TIME_ZONE } from "@/lib/dates";
import { managesAnything } from "@/lib/access";
import { getAttention } from "@/lib/attention-data";
import type { requireMember } from "@/lib/auth";
import { getTheme } from "@/lib/theme-cookie";
import { getClock, getTimeSettings } from "@/lib/time-data";
import { getFeedbackBadges } from "@/lib/feedback-data";
import { getMyAccount } from "@/lib/my-account";
import { countWaiting } from "@/lib/waiting";

type Props = { profile: Awaited<ReturnType<typeof requireMember>>; children: ReactNode };

/** Every signed-in page, with the menu for the viewer's role. */
export async function MemberShell({ profile: { role, full_name, email, lead, views }, children }: Props) {
  const [waiting, manages, theme, clock, feedback, attention, settings] = await Promise.all([
    countWaiting(role),
    managesAnything(),
    getTheme(),
    getClock(),
    getFeedbackBadges().catch(() => ({ unseen: 0, new: 0 })),
    getAttention(),
    getTimeSettings(),
  ]);
  const project = role === "employee" ? (await getMyAccount()).project_name : undefined;
  const viewer = { role, name: full_name ?? email, email, waiting, manages, theme, leads: lead?.project_id, project, views, feedback, unread: attention.counts };
  return (
    <ClockProvider clock={clock}>
      <div className="md:flex">
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        {/* Printed pages, such as a leaver summary saved as PDF, show only what is in them. */}
        <div className="contents print:hidden">
          <Sidebar {...viewer} />
        </div>
        <div className="min-w-0 flex-1">
          <TimeZonePrompt saved={settings.timezone} shown={clock.timezone} ask={settings.timezone === APP_TIME_ZONE && !attention.dismissed.includes("time-zone")} />
          <header className="flex items-center justify-between gap-2 border-b px-2 py-1 md:justify-end md:border-b-0 md:px-6 md:pt-3 md:pb-0 print:hidden">
            <MobileMenu {...viewer} />
            <div className="flex shrink-0 items-center gap-1">
              <ClockButton />
              <AttentionBell attention={attention} timeZone={clock.timezone} />
            </div>
          </header>
          <main id="content" className="px-4 py-6 md:px-6 md:pt-2">
            <div className="max-w-[1100px] space-y-6">{children}</div>
          </main>
        </div>
      </div>
    </ClockProvider>
  );
}
