import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MemberShell } from "@/components/member-shell";
import { PageSkeleton } from "@/components/page-skeleton";
import { movedToProject } from "@/lib/addresses";
import { getViewer, requireMember } from "@/lib/auth";
import { ProjectsOverview } from "./(app)/projects/overview";
import { MyProjectHome } from "./(employee)/my/project/home";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getViewer())?.profile?.role === "employee" ? "My project" : "Projects" };
}

/** Where everyone starts: all projects for an admin, their own for an employee. */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  const profile = await requireMember();
  const isEmployee = profile.role === "employee";
  if (!isEmployee) {
    const moved = movedToProject(await searchParams, "meetings");
    if (moved) redirect(moved);
  }
  return (
    <MemberShell profile={profile}>
      <Suspense fallback={<PageSkeleton />}>{isEmployee ? <MyProjectHome github={(await searchParams).github} /> : <ProjectsOverview />}</Suspense>
    </MemberShell>
  );
}
