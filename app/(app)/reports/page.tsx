import { BarChart3 } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ProjectPicker } from "@/components/project-picker";
import { movedToProject } from "@/lib/addresses";
import { requireAdmin } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { listProjects } from "@/lib/projects";
import { PeriodPicker } from "./period-picker";
import { parseView, Report, ViewTabs, WEEKLY_REPORTS, WeeklyReports } from "./views";

export const metadata: Metadata = { title: "Reports" };

/** Every project together. Choosing one opens the reports in that project. */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requireAdmin();
  const params = await searchParams;
  const weekly = params.view === WEEKLY_REPORTS;
  const moved = movedToProject(weekly ? { ...params, view: undefined } : params, weekly ? "weekly-reports" : "reports");
  if (moved) redirect(moved);

  const projects = await listProjects();
  const choice = parsePeriod(params);
  const view = parseView(params.view, false);
  const current = weekly ? WEEKLY_REPORTS : view;

  return (
    <>
      <PageHeader title="Reports" description="Attendance and weekly reports across every project. Choose a project to see only its own." />
      {projects.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          text="Reports appear once there is a project"
          action={<ButtonLink href="/projects/new">New project</ButtonLink>}
        />
      ) : (
        <>
          <ProjectPicker projects={projects} selected="all" path="/reports" withAll keep={{ ...choice, view: current }}>
            <PeriodPicker key={choice.period} choice={choice} path="/reports" keep={{ view: current }} />
          </ProjectPicker>
          <ViewTabs path="/reports" current={current} choice={choice} />
          {weekly ? <WeeklyReports choice={choice} /> : <Report choice={choice} view={view} />}
        </>
      )}
    </>
  );
}
