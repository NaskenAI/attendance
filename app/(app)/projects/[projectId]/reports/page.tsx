import type { Metadata } from "next";
import Link from "next/link";
import { ProjectReviews } from "@/app/(app)/projects/[projectId]/reviews/project-reviews";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { AreaTabs, parseArea, parseTrend, parseView, Report, REVIEWS, WeeklyReports } from "@/app/(app)/reports/views";
import { canManage } from "@/lib/access";
import { singleParams } from "@/lib/addresses";
import { requireProjectViewer } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { getProject } from "@/lib/projects";

export const metadata: Metadata = { title: "Reports" };

/** The same reports as Reports, for this project only: Attendance, Weekly reports and Code reviews. */
export default async function ProjectReportsPage({ params, searchParams }: PageProps<"/projects/[projectId]/reports">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  const query = await searchParams;
  const choice = parsePeriod(query);
  const area = parseArea(query.view);
  const view = parseView(query.view, true);
  const path = `/projects/${project.id}/reports`;
  const tabs = <AreaTabs path={path} current={area} choice={choice} oneProject />;

  if (area === REVIEWS) {
    return (
      <>
        {tabs}
        <ProjectReviews project={project} query={query} path={path} base={{ view: REVIEWS }} />
      </>
    );
  }
  const keep = singleParams({ view: area === "attendance" ? (view === "summary" ? undefined : view) : area, by: query.by === "month" ? "month" : undefined });
  return (
    <>
      {tabs}
      <PeriodPicker key={choice.period} choice={choice} path={path} keep={keep} />
      {choice.period === "project-start" && !project.start_date && (
        <p className="text-muted-foreground">
          This project has no start date, so all its meetings are shown.{" "}
          {(await canManage(project.id)) && (
            <Link href={`/projects/${project.id}/settings`} className="link">
              Set the start date
            </Link>
          )}
        </p>
      )}
      {area === "attendance" ? (
        <Report choice={choice} project={project} view={view} trend={parseTrend(query)} path={path} />
      ) : (
        <WeeklyReports choice={choice} project={project} />
      )}
    </>
  );
}
