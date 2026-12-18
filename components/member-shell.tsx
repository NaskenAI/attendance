import type { ReactNode } from "react";
import { AttentionBell } from "@/components/attention-bell";
import { ClockControl, ClockProvider } from "@/components/clock";
import { MobileBar, Sidebar } from "@/components/sidebar";
import { managesAnything } from "@/lib/access";
import { getAttention } from "@/lib/attention-data";
import type { requireMember } from "@/lib/auth";
import { getTheme } from "@/lib/theme-cookie";
import { getClock } from "@/lib/time-data";
import { getFeedbackBadges } from "@/lib/feedback-data";
import { countWaiting } from "@/lib/waiting";

type Props = { profile: Awaited<ReturnType<typeof requireMember>>; children: ReactNode };

/** Every signed-in page, with the menu for the viewer's role. */
export async function MemberShell({ profile: { role, full_name, email, lead }, children }: Props) {
  const [waiting, manages, theme, clock, feedback, attention] = await Promise.all([
    countWaiting(role),
    managesAnything(),
    getTheme(),
    getClock(),
    getFeedbackBadges().catch(() => ({ unseen: 0, new: 0 })),
    getAttention(),
  ]);
  const viewer = { role, name: full_name ?? email, email, waiting, manages, theme, leads: lead?.project_id, feedback, unread: attention.counts };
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
          <MobileBar {...viewer} />
          <ClockControl place="top" />
        </div>
        <main id="content" className="min-w-0 flex-1 px-4 py-6 md:px-8">
          <div className="max-w-[1100px] space-y-6">
            <div className="-mb-4 flex justify-end print:hidden">
              <AttentionBell attention={attention} timeZone={clock.timezone} />
            </div>
            {children}
          </div>
        </main>
      </div>
    </ClockProvider>
  );
}
