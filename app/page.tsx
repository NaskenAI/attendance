import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { AttendanceLine } from "@/components/attendance-line";
import { GitHubResultMessage } from "@/components/connect-first";
import { NeedsYou } from "@/components/home/needs-you";
import { SinceYouLastLooked } from "@/components/home/since";
import { TodayForEmployees, TodayForManagers } from "@/components/home/today";
import { MemberShell } from "@/components/member-shell";
import { PageTip } from "@/components/page-tip";
import { PageHeader } from "@/components/page-header";
import { SectionSkeleton } from "@/components/page-skeleton";
import { movedToProject } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { githubMessage } from "@/lib/github-return";

export const metadata: Metadata = { title: "Home" };

const day = z.iso.date().optional().catch(undefined);

/** Where everyone starts: what needs them, today, and what happened since they last looked. */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  const profile = await requireMember();
  const query = await searchParams;
  const employee = profile.role === "employee";
  // Old links to a project's meetings went to the start page.
  if (!employee) {
    const moved = movedToProject(query, "meetings");
    if (moved) redirect(moved);
  }
  return (
    <MemberShell profile={profile}>
      <PageHeader help="home" title="Home" />
      <PageTip id="home" />
      {employee && <GitHubResultMessage message={githubMessage(query.github)} />}
      {/* Each part arrives on its own, so a slow one doesn't hold up the others. */}
      <Suspense fallback={<SectionSkeleton title="Needs you" />}>
        <NeedsYou />
      </Suspense>
      <Suspense fallback={<SectionSkeleton title="Today" />}>
        {employee ? <TodayForEmployees /> : <TodayForManagers owner={profile.role === "super_admin"} />}
      </Suspense>
      <Suspense fallback={<SectionSkeleton title="Since you last looked" />}>
        <SinceYouLastLooked from={day.parse(query.from)} to={day.parse(query.to)} />
      </Suspense>
      {employee && (
        <Suspense fallback={null}>
          <AttendanceLine />
        </Suspense>
      )}
    </MemberShell>
  );
}
