import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { ProjectPicker } from "@/components/project-picker";
import { movedToProject, singleParams } from "@/lib/addresses";
import { requireProjectViewer } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { listProjects } from "@/lib/projects";
import { PeriodPicker } from "./period-picker";
import { AreaTabs, parseArea, parseTrend, parseView, Report, REVIEWS, WeeklyReports } from "./views";

export const metadata: Metadata = { title: "Reports" };

/** Every project together. Choosing one opens the same reports in that project. */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const { role } = await requireProjectViewer();
  const params = await searchParams;
  const moved = movedToProject(params, "reports");
  if (moved) redirect(moved);
  // Time was a tab here; it is private to each person now.
  if (params.view === "time") redirect("/reports");

  const projects = await listProjects();
  const choice = parsePeriod(params);
  const area = parseArea(params.view);
  const view = parseView(params.view, false);
  const keep = { ...choice, view: area === "attendance" ? (view === "summary" ? undefined : view) : area };

  return (
    <>
      <PageHeader help="reports" title="Reports" description={`Across ${role === "super_admin" ? "every project" : "your projects"}. Choose a project to see only its own.`} />
      {projects.length === 0 ? (
        <NoProjects role={role} />
      ) : (
        <>
          <AreaTabs path="/reports" current={area} choice={choice} />
          {area === REVIEWS ? (
            <>
              <p className="max-w-[75ch] text-muted-foreground">Code reviews are kept for each project. Choose one to see its own.</p>
              <ProjectPicker projects={projects} path="/reports" keep={{ view: REVIEWS }} />
            </>
          ) : (
            <>
              <ProjectPicker projects={projects} selected="all" path="/reports" withAll keep={keep}>
                <PeriodPicker key={choice.period} choice={choice} path="/reports" keep={singleParams({ view: keep.view, by: params.by === "month" ? "month" : undefined })} />
              </ProjectPicker>
              {area === "attendance" ? (
                <Report choice={choice} view={view} trend={parseTrend(params)} path="/reports" />
              ) : (
                <WeeklyReports choice={choice} />
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
