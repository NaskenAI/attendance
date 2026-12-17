import type { ReactNode } from "react";
import { MobileBar, Sidebar } from "@/components/sidebar";
import { managesAnything } from "@/lib/access";
import type { requireMember } from "@/lib/auth";
import { getTheme } from "@/lib/theme-cookie";
import { countWaiting } from "@/lib/waiting";

type Props = { profile: Awaited<ReturnType<typeof requireMember>>; children: ReactNode };

/** Every signed-in page, with the menu for the viewer's role. */
export async function MemberShell({ profile: { role, full_name, email, lead }, children }: Props) {
  const [waiting, manages, theme] = await Promise.all([countWaiting(role), managesAnything(), getTheme()]);
  const viewer = { role, name: full_name ?? email, email, waiting, manages, theme, leads: lead?.project_id };
  return (
    <div className="md:flex">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <Sidebar {...viewer} />
      <MobileBar {...viewer} />
      <main id="content" className="min-w-0 flex-1 px-4 py-6 md:px-8">
        <div className="max-w-[1100px] space-y-6">{children}</div>
      </main>
    </div>
  );
}
